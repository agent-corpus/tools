import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { githubPullUrl } from "@agent-corpus/issue-watch";
import { type AdoReference, adoWorkItemLink } from "@agent-corpus/tracker-core";

const execFileAsync = promisify(execFile);

async function azureCli(args: string[]): Promise<unknown> {
  try {
    const { stdout } = await execFileAsync(
      "az",
      [...args, "--detect", "false", "--only-show-errors", "--output", "json"],
      { timeout: 30_000, maxBuffer: 8 * 1024 * 1024, windowsHide: true },
    );
    return JSON.parse(stdout);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new Error("Install Azure CLI and its azure-devops extension");
    }
    throw new Error(
      "Azure DevOps read failed. Check Azure CLI access and its default organization.",
    );
  }
}

function record(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" ? (value as Record<string, unknown>) : {};
}

function string(value: unknown) {
  return typeof value === "string" && value.trim() ? value : undefined;
}

function organizationFromApi(url: unknown) {
  return typeof url === "string"
    ? (
        /^https:\/\/dev\.azure\.com\/([\w-]+)\//i.exec(url)?.[1] ??
        /^https:\/\/([\w-]+)\.visualstudio\.com\//i.exec(url)?.[1]
      )?.toLowerCase()
    : undefined;
}

function id(value: unknown) {
  return typeof value === "number" && Number.isSafeInteger(value) && value > 0 ? value : undefined;
}

const stateCategories = ["Proposed", "InProgress", "Resolved", "Completed", "Removed"] as const;
export type AdoStateCategory = (typeof stateCategories)[number];
export interface AdoItem {
  id: number;
  url: string;
  organization: string;
  project: string;
  title: string;
  workItemType: string;
  state: string;
  changedAt?: string;
  parentId?: number;
  childIds: number[];
  prs: string[];
  unresolvedPrArtifacts: string[];
}

export class InvalidAdoLink extends Error {}

export class AzureBoards {
  private readonly items = new Map<string, Promise<AdoItem>>();
  private readonly categories = new Map<string, Promise<Map<string, AdoStateCategory>>>();

  constructor(private readonly run: typeof azureCli = azureCli) {}

  async item(reference: AdoReference): Promise<AdoItem> {
    const organization = reference.link?.organization;
    const item = await this.readItem(reference.id, organization);
    const linkedProject = reference.link?.project;
    if (linkedProject && linkedProject.toLowerCase() !== item.project.toLowerCase()) {
      // Work item URLs can use a project name or GUID. Confirm any alias before accepting it.
      if (!/^[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12}$/i.test(linkedProject)) {
        throw new InvalidAdoLink("Invalid Azure DevOps link: project does not match the work item");
      }
      const project = record(
        await this.run([
          "devops",
          "project",
          "show",
          `--project=${linkedProject}`,
          `--org=https://dev.azure.com/${item.organization}`,
        ]),
      );
      if (string(project.name)?.toLowerCase() !== item.project.toLowerCase()) {
        throw new InvalidAdoLink("Invalid Azure DevOps link: project does not match the work item");
      }
    }
    return item;
  }

  async readItem(id: number, organization?: string): Promise<AdoItem> {
    const key = `${organization ?? ""}/${id}`;
    const pending = this.items.get(key) ?? this.fetchItem(id, organization);
    this.items.set(key, pending);
    const item = await pending;
    this.items.set(`${item.organization}/${item.id}`, pending);
    return item;
  }

  private async fetchItem(itemId: number, requestedOrganization?: string): Promise<AdoItem> {
    const data = record(
      await this.run([
        "boards",
        "work-item",
        "show",
        "--id",
        String(itemId),
        "--expand",
        "relations",
        ...(requestedOrganization ? [`--org=https://dev.azure.com/${requestedOrganization}`] : []),
      ]),
    );
    const fields = record(data.fields);
    const project = string(fields["System.TeamProject"]);
    const title = string(fields["System.Title"]);
    const workItemType = string(fields["System.WorkItemType"]);
    const state = string(fields["System.State"]);
    const html = record(record(data._links).html);
    const link = typeof html.href === "string" ? adoWorkItemLink(html.href) : undefined;
    const organization = link?.organization ?? organizationFromApi(data.url);
    if (
      data.id !== itemId ||
      !organization ||
      (requestedOrganization && organization !== requestedOrganization) ||
      !project ||
      !title ||
      !workItemType ||
      !state
    )
      throw new Error("Azure DevOps returned incomplete or mismatched work item data");
    const prs = new Set<string>();
    const unresolvedPrArtifacts = new Set<string>();
    const childIds = new Set<number>();
    let parentId = id(fields["System.Parent"]);
    for (const relation of Array.isArray(data.relations) ? data.relations : []) {
      const rel = record(relation);
      const url = string(rel.url);
      if (!url) continue;
      if (rel.rel === "Hyperlink" || rel.rel === "ArtifactLink") {
        const pr = githubPullUrl(url);
        if (pr) prs.add(pr);
        else if (rel.rel === "ArtifactLink" && /^vstfs:\/\/\/GitHub\/PullRequest\//i.test(url)) {
          unresolvedPrArtifacts.add(url);
        }
      } else if (organizationFromApi(url) === organization) {
        const relatedId = id(Number(/\/_apis\/wit\/workitems\/([1-9]\d*)\/?$/i.exec(url)?.[1]));
        if (!relatedId) continue;
        if (rel.rel === "System.LinkTypes.Hierarchy-Forward") childIds.add(relatedId);
        if (rel.rel === "System.LinkTypes.Hierarchy-Reverse") parentId ??= relatedId;
      }
    }
    return {
      id: itemId,
      organization,
      project,
      title,
      workItemType,
      state,
      parentId,
      changedAt: string(fields["System.ChangedDate"]),
      url: `https://dev.azure.com/${organization}/${encodeURIComponent(project)}/_workitems/edit/${itemId}`,
      childIds: [...childIds],
      prs: [...prs],
      unresolvedPrArtifacts: [...unresolvedPrArtifacts],
    };
  }

  async category(item: AdoItem): Promise<AdoStateCategory> {
    const key = JSON.stringify([item.organization, item.project, item.workItemType]);
    let pending = this.categories.get(key);
    if (!pending) {
      pending = this.fetchCategories(item);
      this.categories.set(key, pending);
    }
    const category = (await pending).get(item.state);
    if (!category) throw new Error(`No Azure DevOps state category reported for "${item.state}"`);
    return category;
  }

  private async fetchCategories(item: AdoItem) {
    const type = record(
      await this.run([
        "devops",
        "invoke",
        "--area",
        "wit",
        "--resource",
        "workitemtypes",
        `--org=https://dev.azure.com/${item.organization}`,
        "--route-parameters",
        `project=${item.project}`,
        `type=${item.workItemType}`,
        "--api-version",
        "7.1",
      ]),
    );
    const pairs = new Map<string, AdoStateCategory>();
    for (const value of Array.isArray(type.states) ? type.states : []) {
      const entry = record(value);
      const name = string(entry.name);
      const category = stateCategories.find((category) => category === entry.category);
      if (name && category) pairs.set(name, category);
    }
    return pairs;
  }
}
