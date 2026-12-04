import { GithubClient } from "@agent-corpus/pr-watch";
import { expect, it } from "vitest";
import { issueRef, observeIssue } from "./index.js";

it.each([
  "http://github.com/a/b/issues/1",
  "https://attacker.test/a/b/issues/1",
  "https://github.com/a/b/pull/1",
  "https://github.com/a/b/issues/0",
])("refuses non-issue URLs: %s", (url) => {
  expect(() => issueRef(url)).toThrow();
});
it("detects comment-only changes while ignoring observation time", async () => {
  let body = "First";
  const client = new GithubClient({
    fetch: async (url) =>
      new Response(
        JSON.stringify(
          String(url).includes("/comments")
            ? [
                {
                  id: 1,
                  body,
                  html_url: "https://github.com/a/b/issues/1#comment",
                  updated_at: "2026-01-01",
                },
              ]
            : {
                title: "Plan",
                body: "Body",
                state: "open",
                updated_at: "2026-01-01",
                html_url: "https://github.com/a/b/issues/1",
                labels: [],
              },
        ),
        { status: 200 },
      ),
  });
  const first = await observeIssue("https://github.com/a/b/issues/1", client);
  const second = await observeIssue(first.url, client);
  expect(second.revision).toBe(first.revision);
  body = "Changed";
  expect((await observeIssue(first.url, client)).revision).not.toBe(first.revision);
});

it("extracts PR evidence from a readable plan issue body and preserves fenced plan precedence", async () => {
  const url = "https://github.com/owner/repo/issues/7";
  let body = [
    "## Plan",
    "1. Build it (ADO #7)",
    "## Links",
    "[Open PR](https://github.com/Owner/Repo/pull/10)",
    "https://github.com/owner/repo/pull/10#issuecomment-12",
    "<https://github.com/another/repo/pull/12>",
    "```md",
    "https://github.com/owner/repo/pull/99",
    "```",
  ].join("\n");
  const client = new GithubClient({
    fetch: async (url) =>
      Response.json(
        String(url).includes("/comments")
          ? [{ id: 1, body: "https://github.com/owner/repo/pull/98" }]
          : { html_url: url, title: "Plan", body, state: "open", labels: [] },
      ),
  });
  const issue = await observeIssue(url, client);
  expect(issue.readablePlan?.prs).toEqual([
    "https://github.com/owner/repo/pull/10",
    "https://github.com/another/repo/pull/12",
  ]);
  expect(issue.readablePlan?.units[0]?.ado?.id).toBe(7);
  body += "\n```tracking-plan\nbroken\n```";
  expect((await observeIssue(url, client)).readablePlan).toBeUndefined();
});
