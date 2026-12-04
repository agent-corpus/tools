import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { report } from "@agent-corpus/task-report";
import { planSchema } from "@agent-corpus/tracker-core";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { type AdoItem, AzureBoards } from "./azure-boards.js";
import { dashboard, readiness, refresh, register, remove } from "./index.js";

let dir: string;
const plan = {
  version: 1,
  id: "sample",
  name: "Sample",
  units: [
    { id: "a", title: "First", status: "done", approval: "not-required" },
    { id: "b", title: "Second", status: "planned", dependsOn: ["a"], approval: "pending" },
  ],
};
beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), "project-watch-"));
  vi.stubEnv("TRACKER_HOME", join(dir, "state"));
});
afterEach(async () => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  await rm(dir, { recursive: true, force: true });
});
it("keeps dependency readiness separate from scope approval", () => {
  const units = readiness(planSchema.parse(plan));
  expect(units[1]?.dependenciesSatisfied).toBe(true);
  expect(units[1]?.canStart).toBe(false);
  const approved = structuredClone(plan);
  approved.units = approved.units.map((u) => ({ ...u, approval: "not-required" }));
  expect(readiness(planSchema.parse(approved))[1]?.canStart).toBe(true);
});
it("retains the last valid plan on failure, recovers, and deduplicates observations", async () => {
  const file = join(dir, "plan.json");
  await writeFile(file, JSON.stringify(plan));
  const id = await register(file);
  expect(await register(file)).toBe(id);
  await Promise.all([refresh(), refresh()]);
  let d = await dashboard();
  expect(d.projects).toHaveLength(1);
  expect(d.events).toHaveLength(1);
  expect(d.projects[0]?.completed).toBe(1);
  await writeFile(file, "broken");
  await refresh();
  d = await dashboard();
  expect(d.projects[0]?.stale).toBe(true);
  expect(d.projects[0]?.plan?.name).toBe("Sample");
  await writeFile(file, JSON.stringify({ ...plan, name: "Updated" }));
  await refresh();
  d = await dashboard();
  expect(d.projects[0]?.error).toBeUndefined();
  expect(d.projects[0]?.name).toBe("Updated");
  expect(d.events).toHaveLength(2);
  await report({
    id: "agent",
    project: id,
    unit: "b",
    agent: "Worker",
    status: "done",
    message: "Reported done",
  });
  d = await dashboard();
  expect(d.projects[0]?.tasks).toHaveLength(1);
  expect(d.projects[0]?.completed).toBe(1);
  await remove(id);
  expect((await dashboard()).projects).toHaveLength(0);
});

it("normalizes issue sources before registration", async () => {
  const first = await register("https://github.com/Owner/Repo/issues/123/");
  expect(await register("https://github.com/owner/repo/issues/123")).toBe(first);
  expect((await dashboard()).projects).toHaveLength(1);
});

it("collects Azure Boards progress and independent GitHub evidence through a registered issue", async () => {
  const url = "https://github.com/team/project/issues/7";
  const pr = "https://github.com/team/project/pull/18";
  const companionPr = "https://github.com/team/companion/pull/8";
  const adoUrl = (id: number) => `https://dev.azure.com/example/Project/_workitems/edit/${id}`;
  const body = [
    "## Goal",
    "Release the integration.",
    "## Plan",
    "1. Parent work item (ADO #11)",
    `2. Child work item ([ADO #12](${adoUrl(12)}))`,
    "3. Accidental repeat (ADO #12)",
    "4. Auth failure (ADO #13)",
    `5. Malformed ([ADO #25](${adoUrl(26)}))`,
    "6. Verification pending (ADO #14)",
    "7. Ready to start (ADO #15)",
    "8. Removed from board (ADO #16)",
    "9. Missing state category (ADO #17)",
    "10. Plan without a work item",
    "## Links",
    `[Release candidate](${pr})`,
  ].join("\n");
  const item = (id: number, state: string): AdoItem => ({
    id,
    organization: "example",
    project: "Project",
    title: `ADO item ${id}`,
    url: adoUrl(id),
    workItemType: "User Story",
    state,
    childIds: [],
    prs: [],
    unresolvedPrArtifacts: [],
  });
  const items: Record<number, AdoItem> = {
    11: { ...item(11, "Released"), childIds: [12] },
    12: {
      ...item(12, "Building"),
      parentId: 11,
      prs: [companionPr],
    },
    14: item(14, "Ready to verify"),
    15: item(15, "Triaged"),
    16: item(16, "Removed"),
    17: item(17, "Done"),
  };
  const readItem = vi.spyOn(AzureBoards.prototype, "item").mockImplementation(async ({ id }) => {
    const result = items[id];
    if (!result) throw new Error("ADO access unavailable");
    return { ...result };
  });
  vi.spyOn(AzureBoards.prototype, "category").mockImplementation(async (item) => {
    switch (item.state) {
      case "Released":
        return "Completed";
      case "Building":
        return "InProgress";
      case "Ready to verify":
        return "Resolved";
      case "Triaged":
        return "Proposed";
      case "Removed":
        return "Removed";
      default:
        throw new Error("Azure DevOps did not report this state category");
    }
  });
  const reviewUrl = `${pr}#pullrequestreview-20`;
  const fetchGithub = vi.fn(async (input: string | URL | Request) => {
    const path = new URL(String(input)).pathname;
    if (path === "/repos/team/project/issues/7") {
      return Response.json({ html_url: url, title: "Rollout", body, state: "open", labels: [] });
    }
    if (/\/pulls\/\d+$/.test(path)) {
      return Response.json({
        title: "Release PR",
        html_url: pr,
        user: { login: "contributor" },
        state: "closed",
        merged: true,
        mergeable: true,
        base: { ref: "main", sha: "base" },
        head: { ref: "test", sha: "head" },
      });
    }
    if (path.endsWith("/reviews"))
      return Response.json([
        { id: 20, user: { login: "reviewer" }, state: "APPROVED", html_url: reviewUrl },
      ]);
    if (path.endsWith("/check-runs")) {
      return Response.json({
        check_runs: [{ name: "lint", status: "completed", conclusion: "failure" }],
      });
    }
    if (path.endsWith("/status")) return Response.json({ total_count: 0, statuses: [] });
    if (path.endsWith("/comments"))
      return Response.json([
        ...(path.endsWith("/issues/7/comments")
          ? [{ body: "https://github.com/team/project/pull/99" }]
          : []),
      ]);
    throw new Error(`Unexpected GitHub path ${path}`);
  });
  vi.stubGlobal("fetch", fetchGithub);
  vi.stubEnv("GH_TOKEN", "test");
  await register(url);
  await refresh();

  const first = (await dashboard()).projects[0];
  expect(first?.error).toBeUndefined();
  expect(first).toMatchObject({ name: "Rollout", completed: 0, total: 8, stale: true });
  expect(first?.units.map(({ status }) => status)).toEqual([
    "done",
    "active",
    "active",
    "unknown",
    "unknown",
    "active",
    "planned",
    "paused",
    "unknown",
    "unknown",
  ]);
  expect(first?.readablePlan?.goal).toBe("Release the integration.");
  expect(first?.units[1]).toMatchObject({
    evidence: [adoUrl(12)],
    prs: [companionPr],
    item: { title: "ADO item 12" },
  });
  expect(first?.attention.map(({ detail }) => detail)).toEqual(
    expect.arrayContaining([
      expect.stringContaining("Parent-child overlap"),
      expect.stringContaining("Duplicate ADO #12"),
      "ADO access unavailable",
      expect.stringContaining("Invalid Azure DevOps reference"),
      expect.stringContaining("did not report this state category"),
    ]),
  );
  expect(readItem.mock.calls.map(([ref]) => ref.id)).not.toContain(25);
  expect(first?.prs[pr]).toMatchObject({
    state: "merged",
    checks: { state: "failure", failing: ["lint"] },
    reviews: [{ state: "APPROVED", user: "reviewer", url: reviewUrl }],
  });
  expect(
    fetchGithub.mock.calls.some(([url]) => String(url).includes("/team/companion/pulls/8")),
  ).toBe(true);
  expect(Object.keys(first?.prs ?? {})).toHaveLength(2);

  items[12] = { ...items[12], state: "Released" } as AdoItem;
  await refresh();
  const next = await dashboard();
  expect(next.projects[0]).toMatchObject({ completed: 1, total: 8 });
  expect(next.events.some((event) => event.title === "Child work item: Released")).toBe(true);

  delete items[12];
  await refresh();
  const unavailable = (await dashboard()).projects[0];
  expect(unavailable).toMatchObject({ completed: 0, total: 8, stale: true });
  expect(unavailable?.units[1]).toMatchObject({ status: "unknown", counted: true });

  items[11] = item(11, "Released");
  items[12] = { ...item(12, "Released"), parentId: 20 };
  vi.spyOn(AzureBoards.prototype, "readItem").mockRejectedValue(new Error("Unavailable"));
  await refresh();
  const incompleteHierarchy = (await dashboard()).projects[0];
  expect(incompleteHierarchy).toMatchObject({ completed: 1, total: 9, stale: true });
  expect(incompleteHierarchy?.units[1]).toMatchObject({
    status: "done",
    hierarchyError: expect.stringContaining("ADO #20"),
  });
  expect(
    incompleteHierarchy?.attention.some(({ detail }) => detail.includes("ancestry unavailable")),
  ).toBe(true);
});
