# @agent-corpus/project-watch

Multi-project registration, readiness, observations, and event history. Register a
GitHub issue with a numbered Markdown plan to see its Azure Boards progress and
linked GitHub PR evidence. The Azure CLI with the azure-devops extension provides
work item data. Use the default Azure DevOps organization for plain ADO IDs.

See [the setup and operations guide](https://github.com/agent-corpus/tools/blob/main/docs/live-trackers.md) and [the plan contract](https://github.com/agent-corpus/tools/blob/main/docs/tracking-plan-v1.md).

From a built checkout, run `node packages/project-watch/dist/cli.js usage` for commands.
Use `usage --json` for a machine-readable manifest.

State defaults to `~/.agent-corpus/trackers`. Set `TRACKER_HOME` to isolate a workspace.

Results are JSON or NDJSON. Exit codes: 0 success, 1 failure.
