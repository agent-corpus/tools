import { expect, it } from "vitest";
import { parseReadablePlan } from "./index.js";

it("reads numbered plan lines and preserves the goal and unlinked entries", () => {
  expect(
    parseReadablePlan(
      [
        "## Goal",
        "",
        "Finish the rollout.",
        "",
        "~~~md",
        "## Plan",
        "1. Ignore the example (ADO #1)",
        "~~~",
        "",
        "## Plan",
        "",
        "1. Resolve the plain reference (ADO #21)",
        "2. Resolve the linked reference ([ADO #22](https://dev.azure.com/Example/My%20Project/_workitems/edit/22))",
        "3. Describe the scope (without an item)",
        "<!--",
        "4. Ignore hidden text (ADO #4)",
        "-->",
        "## Current state",
        "1. Ignore this line (ADO #5)",
      ].join("\r\n"),
    ),
  ).toEqual({
    goal: "Finish the rollout.",
    units: [
      { id: "plan-1", title: "Resolve the plain reference", line: 12, ado: { id: 21 } },
      {
        id: "plan-2",
        title: "Resolve the linked reference",
        line: 13,
        ado: {
          id: 22,
          link: {
            organization: "example",
            project: "My Project",
            id: 22,
            url: "https://dev.azure.com/example/My%20Project/_workitems/edit/22",
          },
        },
      },
      { id: "plan-3", title: "Describe the scope (without an item)", line: 14 },
    ],
  });
  expect(parseReadablePlan("## Plan\n\n## Links\n")).toEqual({ goal: "", units: [] });
  expect(parseReadablePlan("## Notes\n1. A line (ADO #21)")).toBeUndefined();
});

it.each([
  "http://dev.azure.com/example/Project/_workitems/edit/21",
  "https://example.invalid/example/Project/_workitems/edit/21",
  "https://dev.azure.com@example.invalid/example/Project/_workitems/edit/21",
  "https://dev.azure.com/example/Project/_workitems/edit/22",
  "https://dev.azure.com/example/Project/_boards/board/21",
  "https://dev.azure.com/example/%2fProject/_workitems/edit/21",
  "./relative",
])("keeps an invalid work item link visible without resolving it: %s", (url) => {
  expect(parseReadablePlan(`## Plan\n1. Implement ([ADO #21](${url}))`)?.units).toEqual([
    {
      id: "plan-1",
      title: "Implement",
      line: 2,
      error: "Invalid Azure DevOps reference on plan line 2",
    },
  ]);
});

it("reads the final reference and keeps earlier ADO mentions in the title", () => {
  const body = [
    "## Plan",
    "1. Replace the exporter (ADO #11) with the new one (ADO #12)",
    "2. Describe the exporter (ADO #11), then update the report",
    "3. Replace ([ADO #11](https://dev.azure.com/example/Project/_workitems/edit/11)) with the documented exporter ([ADO #12](https://dev.azure.com/example/Project/_workitems/edit/12))",
  ].join("\n");

  expect(parseReadablePlan(body)?.units).toMatchObject([
    { title: "Replace the exporter (ADO #11) with the new one", ado: { id: 12 } },
    { title: "Describe the exporter (ADO #11), then update the report" },
    {
      title:
        "Replace ([ADO #11](https://dev.azure.com/example/Project/_workitems/edit/11)) with the documented exporter",
      ado: { id: 12, link: { project: "Project" } },
    },
  ]);
  expect(parseReadablePlan(body)?.units[1]?.ado).toBeUndefined();
});

it.each([
  "(ADO #)",
  "(ADO #12",
  "([ADO #12](https://dev.azure.com/example/Project/_workitems/edit/12)",
  "([ADO #]())",
])("reports a malformed trailing reference: %s", (suffix) => {
  expect(parseReadablePlan(`## Plan\n1. Implement ${suffix}`)?.units[0]).toMatchObject({
    title: "Implement",
    error: "Invalid Azure DevOps reference on plan line 2",
  });
});

it("counts top-level numbered items while ignoring nested steps and code", () => {
  const body = [
    "## Plan",
    "1. Publish the release (ADO #11)",
    "   1. Check staging (ADO #12)",
    "  2. Document follow-up (ADO #13)",
    "     1. Check formatting (ADO #14)",
    "10. Deploy with a two-digit marker (ADO #15)",
    "   3. Three spaces is shallower than this list item's content (ADO #16)",
    "- Supplement",
    "  1. Optional check (ADO #17)",
    "   1. Another optional check (ADO #18)",
    "",
    "     1. Code example (ADO #19)",
    "4. Finish the release (ADO #20)",
    "5.",
    "   1. Nested under an empty item (ADO #21)",
  ].join("\n");

  expect(parseReadablePlan(body)?.units.map((unit) => unit.ado?.id)).toEqual([11, 13, 15, 16, 20]);
});

it.each(["   ", "\t"])(
  "keeps the outer plan active across a nested heading with %j indentation",
  (indent) => {
    const body = [
      "## Plan",
      "1. Ship the feature (ADO #11)",
      "",
      `${indent}## Notes for the feature`,
      `${indent}1. Check staging (ADO #12)`,
      "",
      "2. Complete the rollout (ADO #22)",
      "## Notes",
      "1. Follow-up outside the plan (ADO #23)",
    ].join("\n");

    expect(parseReadablePlan(body)?.units.map((unit) => unit.ado?.id)).toEqual([11, 22]);
  },
);

it("treats headings shallower than list content as outer section changes", () => {
  const body = [
    "## Plan",
    "10. Ship the feature (ADO #11)",
    "   ## Goal",
    "Summarize the release.",
    "   ## Plan",
    "  1. Archive the release (ADO #22)",
    "# Appendices",
    "1. Follow-up outside the plan (ADO #23)",
  ].join("\n");

  const plan = parseReadablePlan(body);
  expect(plan?.goal).toBe("Summarize the release.");
  expect(plan?.units.map((unit) => unit.ado?.id)).toEqual([11, 22]);
});

it("does not start a plan from a heading inside another section's list", () => {
  const body = ["## Notes", "- An example", "  ## Plan", "  1. Example item (ADO #11)"].join("\n");

  expect(parseReadablePlan(body)).toBeUndefined();
});
