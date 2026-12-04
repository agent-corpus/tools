import { adoWorkItemLink } from "@agent-corpus/tracker-core";
import { expect, it, vi } from "vitest";
import { AzureBoards } from "./azure-boards.js";

const organization = "example";
const project = "Project Name";
const itemFixture = {
  id: 22,
  url: "https://dev.azure.com/example/_apis/wit/workItems/22",
  fields: {
    "System.TeamProject": project,
    "System.Title": "Title from ADO",
    "System.WorkItemType": "User Story",
    "System.State": "Released",
    "System.ChangedDate": "2026-01-01T12:00:00Z",
  },
  relations: [
    {
      rel: "System.LinkTypes.Hierarchy-Reverse",
      url: "https://example.visualstudio.com/_apis/wit/workItems/20",
    },
    {
      rel: "System.LinkTypes.Hierarchy-Forward",
      url: "https://dev.azure.com/example/_apis/wit/workItems/23",
    },
    { rel: "Hyperlink", url: "https://github.com/owner/repo/pull/31" },
    { rel: "ArtifactLink", url: "vstfs:///GitHub/PullRequest/repository-guid%2f14" },
  ],
};

it("uses the Azure CLI default for plain IDs and reads state metadata from the returned project and type", async () => {
  const run = vi.fn(async (args: string[]) =>
    args.includes("show") ? itemFixture : { states: [{ name: "Released", category: "Completed" }] },
  );
  const boards = new AzureBoards(run);
  const item = await boards.item({ id: 22 });
  expect(run.mock.calls[0]?.[0]).toEqual([
    "boards",
    "work-item",
    "show",
    "--id",
    "22",
    "--expand",
    "relations",
  ]);
  expect(item).toEqual({
    id: 22,
    organization,
    project,
    title: "Title from ADO",
    workItemType: "User Story",
    state: "Released",
    changedAt: "2026-01-01T12:00:00Z",
    parentId: 20,
    childIds: [23],
    url: "https://dev.azure.com/example/Project%20Name/_workitems/edit/22",
    prs: ["https://github.com/owner/repo/pull/31"],
    unresolvedPrArtifacts: ["vstfs:///GitHub/PullRequest/repository-guid%2f14"],
  });
  expect(await boards.category(item)).toBe("Completed");
  await expect(boards.category({ ...item, state: "Done" })).rejects.toThrow(
    "No Azure DevOps state category",
  );
  expect(run.mock.calls[1]?.[0]).toEqual([
    "devops",
    "invoke",
    "--area",
    "wit",
    "--resource",
    "workitemtypes",
    "--org=https://dev.azure.com/example",
    "--route-parameters",
    "project=Project Name",
    "type=User Story",
    "--api-version",
    "7.1",
  ]);
  expect(run).toHaveBeenCalledTimes(2);
});

it("uses the linked organization and rejects a mismatched project even when the ID exists", async () => {
  const run = vi.fn(async (_args: string[]) => itemFixture);
  const boards = new AzureBoards(run);
  const link = adoWorkItemLink(
    "https://example.visualstudio.com/DefaultCollection/Incorrect/_workitems/edit/22",
  );
  expect(link).toBeDefined();
  await expect(boards.item({ id: 22, link })).rejects.toThrow("project does not match");
  expect(run.mock.calls[0]?.[0]).toContain("--org=https://dev.azure.com/example");
});
