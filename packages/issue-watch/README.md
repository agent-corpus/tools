# @agent-corpus/issue-watch

GitHub issue snapshots and change events. Snapshots of readable tracking issues include
their parsed Markdown plan and explicit PR links from the issue body. Use Project Watch
to fetch Azure Boards work items and GitHub PR evidence.

See [the setup and operations guide](https://github.com/agent-corpus/tools/blob/main/docs/live-trackers.md) and [the plan contract](https://github.com/agent-corpus/tools/blob/main/docs/tracking-plan-v1.md).

From a built checkout, run `node packages/issue-watch/dist/cli.js usage` for commands.
Use `usage --json` for a machine-readable manifest.

State defaults to `~/.agent-corpus/trackers`. Set `TRACKER_HOME` to isolate a workspace.

Results are JSON or NDJSON. Exit codes: 0 success, 1 failure.
