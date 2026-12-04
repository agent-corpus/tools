import { parseReadablePlan } from "@agent-corpus/tracker-core";
import { expect, it, vi } from "vitest";
import { AzureBoards } from "./azure-boards.js";
import { observeReadablePlan } from "./readable-plan.js";

function item(id: number, parent?: number, project = "Project", organization = "example") {
  return {
    id,
    url: `https://dev.azure.com/${organization}/_apis/wit/workItems/${id}`,
    fields: {
      "System.Title": `Item ${id}`,
      "System.TeamProject": project,
      "System.WorkItemType": "Work Item",
      "System.State": "Released",
      "System.Parent": parent,
    },
  };
}

const planBody = [
  "## Plan",
  "1. Epic (ADO #10)",
  "2. Story ([ADO #30](https://dev.azure.com/example/Companion/_workitems/edit/30))",
  "3. Bug (ADO #31)",
  "4. Unrelated same ID ([ADO #20](https://dev.azure.com/other/Project/_workitems/edit/20))",
].join("\n");

function fixture(intermediate: () => unknown) {
  const run = vi.fn(async (args: string[]) => {
    if (args.includes("invoke")) return { states: [{ name: "Released", category: "Completed" }] };
    const id = Number(args[args.indexOf("--id") + 1]);
    if (id === 20 && args.includes("--org=https://dev.azure.com/other")) {
      return item(20, undefined, "Project", "other");
    }
    if (id === 20) return intermediate();
    if (id === 30) return item(30, 20, "Companion");
    if (id === 31) return item(31, 20);
    return item(id);
  });
  const boards = new AzureBoards(run);
  const plan = parseReadablePlan(planBody);
  if (!plan) throw new Error("Missing test plan");
  return { run, boards, plan };
}

it("finds a listed ancestor through a cached intermediate across projects within the same organization", async () => {
  const { run, boards, plan } = fixture(() => item(20, 10));
  const result = await observeReadablePlan(plan, boards);
  expect(result.units.map((unit) => unit.counted)).toEqual([false, true, true, true]);
  expect(result.units[0]?.warnings).toEqual([
    expect.stringContaining("Parent-child overlap with ADO #30"),
    expect.stringContaining("Parent-child overlap with ADO #31"),
  ]);
  expect(
    run.mock.calls.filter(
      ([args]) => args.includes("--org=https://dev.azure.com/example") && args.includes("20"),
    ),
  ).toHaveLength(1);
});

it("flags unavailable ancestry without silently treating the items as disjoint", async () => {
  const { run, boards, plan } = fixture(() => {
    throw new Error("Unavailable");
  });
  const result = await observeReadablePlan(plan, boards);
  expect(result.units.map((unit) => unit.counted)).toEqual([true, true, true, true]);
  expect(result.units[1]).toMatchObject({
    status: "done",
    hierarchyError: expect.stringContaining("ADO #20"),
  });
  expect(result.units[2]?.hierarchyError).toContain("ADO #20");
  expect(result.units[0]?.hierarchyError).toBeUndefined();
  expect(result.units[3]?.hierarchyError).toBeUndefined();
  expect(
    run.mock.calls.filter(
      ([args]) => args.includes("--org=https://dev.azure.com/example") && args.includes("20"),
    ),
  ).toHaveLength(1);
});

it("bounds hierarchy reads and reports when a chain cannot be fully checked", async () => {
  const plan = parseReadablePlan("## Plan\n1. Epic (ADO #10)\n2. Story (ADO #30)");
  if (!plan) throw new Error("Missing test plan");
  const run = vi.fn(async (args: string[]) => {
    if (args.includes("invoke")) return { states: [{ name: "Released", category: "Completed" }] };
    const id = Number(args[args.indexOf("--id") + 1]);
    return item(id, id >= 30 ? id + 1 : undefined);
  });

  const result = await observeReadablePlan(plan, new AzureBoards(run));
  expect(result.units[1]?.hierarchyError).toContain("hierarchy lookup limit reached");
  expect(run.mock.calls.filter(([args]) => args.includes("work-item"))).toHaveLength(22);
});
