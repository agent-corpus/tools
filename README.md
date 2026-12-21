# agent-corpus/tools

[![CI](https://github.com/agent-corpus/tools/actions/workflows/ci.yml/badge.svg)](https://github.com/agent-corpus/tools/actions/workflows/ci.yml)
[![npm](https://img.shields.io/npm/v/@agent-corpus/pr-watch.svg?label=%40agent-corpus%2Fpr-watch)](https://www.npmjs.com/package/@agent-corpus/pr-watch)
[![Node](https://img.shields.io/node/v/@agent-corpus/pr-watch.svg)](https://nodejs.org)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Small, composable developer tools for **coding agents** — written in TypeScript, published to npm
under the [`@agent-corpus`](https://www.npmjs.com/org/agent-corpus) scope.

Every tool follows the same principles:

- **Agent-agnostic.** Plain CLIs and libraries. Nothing is tied to a particular agent, IDE or model.
- **Self-describing.** Each CLI has a `usage` command that prints a guide written for an agent to
  read, plus a machine-readable `--json` manifest.
- **Machine-first output.** Structured output on stdout (NDJSON/JSON), diagnostics on stderr,
  documented exit codes.
- **Few dependencies.** Prefer the Node standard library.
- **[ReMynd](https://remyndai.com)** - Desktop app that gives your computer local photographic memory for you and your AI agents. Works with Claude Code, Codex, or any MCP agent on the free plan; local transcription and zero-retention cloud AI endpoints.

## Packages

| Package                                                   | Description                                                                                                                | npm                                                                                                                     |
| --------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------- |
| [`@agent-corpus/pr-watch`](packages/pr-watch)             | Block until something actionable happens on a GitHub PR (stale branch, new review, failing CI, conflicts) and emit events. | [![npm](https://img.shields.io/npm/v/@agent-corpus/pr-watch.svg)](https://www.npmjs.com/package/@agent-corpus/pr-watch) |
| [`@agent-corpus/tracker-core`](packages/tracker-core)     | Versioned tracking-plan validation and atomic local state.                                                                 | Initial release                                                                                                         |
| [`@agent-corpus/issue-watch`](packages/issue-watch)       | GitHub issue snapshots and change events.                                                                                  | Initial release                                                                                                         |
| [`@agent-corpus/task-report`](packages/task-report)       | Durable agent reports with expiring heartbeats.                                                                            | Initial release                                                                                                         |
| [`@agent-corpus/project-watch`](packages/project-watch)   | Multi-project registration, readiness, observations, and event history.                                                    | Initial release                                                                                                         |
| [`@agent-corpus/live-board`](packages/live-board)         | A local React project board with live updates.                                                                             | Initial release                                                                                                         |
| [`@agent-corpus/agent-scaffold`](packages/agent-scaffold) | Create canonical skill and agent scaffolds with native references.                                                         | Initial release pending                                                                                                 |
| [`@agent-corpus/audit-log`](packages/audit-log)           | Capture, query, and export correlated audit events in private JSONL files.                                                 | Initial release pending                                                                                                 |
| [`@agent-corpus/policy-manager`](packages/policy-manager) | Evaluate session permissions with private audit logs and native hook adapters.                                             | Initial release pending                                                                                                 |

## Quick look

```sh
npx @agent-corpus/pr-watch usage          # the guide an agent should read first
npx @agent-corpus/pr-watch watch https://github.com/OWNER/REPO/pull/123 --timeout 30m
```

## Repository layout

```
.
├── packages/            one directory per published package
│   └── pr-watch/
├── docs/                architecture, contributing a package, releasing, agent integration
├── .changeset/          pending release notes (Changesets)
└── .github/             CI, release workflow, issue/PR templates
```

Tooling: npm workspaces, TypeScript (ESM, `tsc`), [Vitest](https://vitest.dev),
[Biome](https://biomejs.dev), [Changesets](https://github.com/changesets/changesets).

## Development

Requires Node.js 20.19+ or 22.12+ for the full workspace.

For the local project board, see [Live trackers](docs/live-trackers.md).

Changesets release tooling requires a supported Node.js 22.11+ runtime. CI validates release metadata
with `npm run check:changesets` on Node.js 22 and 24, alongside full verification on Node.js 20, 22, and 24.

```sh
npm install
npm run verify      # lint + build + typecheck + test (what CI runs)
npm run lint:fix    # auto-format
```

See [CONTRIBUTING.md](CONTRIBUTING.md), [docs/adding-a-package.md](docs/adding-a-package.md) and
[docs/releasing.md](docs/releasing.md).

### Releasing

Versions are managed with [Changesets](https://github.com/changesets/changesets) and published to npm
by GitHub Actions (trusted publishing, with provenance) when a version bump merges to `main`:
add a changeset in your PR (`npm run changeset`); a maintainer later runs `npm run version-packages`
in a release PR and merges it. Details in [docs/releasing.md](docs/releasing.md).

## License

[MIT](LICENSE)
