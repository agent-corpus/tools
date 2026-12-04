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
