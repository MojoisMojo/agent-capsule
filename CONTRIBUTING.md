# Contributing to Agent Capsule

Start with the [architecture and source map](docs/ARCHITECTURE.md). Search [existing issues](https://github.com/agentcapsule/agent-capsule/issues) before proposing a larger change. The repository uses [these labels](.github/labels.yml) for triage.

## Choose a base and PR target

Start 1.4 changes from `upstream/dev` and target `dev` in your pull request. `main` tracks releases.

Clone your fork as `origin` and add the upstream remote once.

```sh
git remote add upstream https://github.com/agentcapsule/agent-capsule.git
git fetch upstream dev
git switch --no-track -c feat/short-description upstream/dev
```

Keep each commit focused and use Conventional Commits. Push the topic branch to your fork and select the matching upstream base in GitHub.

## Build on Windows, Linux or macOS

Install Git, Node.js 24 and Bun 1.4.5 to match [CI](.github/workflows/ci.yml). Use a short checkout path on Windows. From the repository root, run these commands in PowerShell or a POSIX shell.

```sh
bun install --frozen-lockfile
bun run build
bun run check:static
bun run test:unit
```

Build first. The build generates the Pi projection types used by TypeScript. It also fetches the [pinned Pi and DSH sources](runtime-pins.json) into `.cache/runtimes/`. Keep that cache, `lib/` and `node_modules/` out of commits. `bun run dev:setup --no-deps` prepares just the sources. Windows builds skip upstream host dependencies automatically. On Linux or macOS, use `CAPSULE_DEV_SETUP_SKIP_DEPS=1 bun run build` for the same source-only build.

| Command | Windows | Linux and macOS |
| --- | --- | --- |
| `bun run check:static` | TypeScript, session specifications, public links and path audit | Same |
| `bun run test:unit` | Explicit synthetic unit suite | Same |
| `bun run check` | Static checks and unit suite | Static checks and sandboxed portable corpus |
| `bun run test` | Unit suite | Full sandboxed suite, including native tools and benchmarks |
| `bun run test:corpus` | Use Linux or macOS | Corpus including native host checks |

### Reproduce a PR check

For a documentation change, run `bun run check:docs` from a Git checkout with Bun. It checks internal links, public names, essential installation and usage instructions, machine paths and common credential formats. It needs no dependency installation or build. Keep credentials out of examples even when their format is unknown to the scanner.

After building, run `bun run check:pr` for all five groups on your host, or run just the failing group below. On Linux and macOS the integration tests use the project sandbox. Install ripgrep and enable the system sandbox. Linux also needs `bwrap` and `socat`.

| Group | Command | Linux and macOS | Windows |
| --- | --- | --- | --- |
| Quality | `bun run check:quality` | Static checks, units, harness boundaries, README examples and workflows | Static checks and units |
| Core | `bun run test:core` | Store integrity, recovery, sharing, cache, CLI and onboarding | Store integrity, recovery and sharing |
| Migration | `bun run test:migration` | Indexed sessions, paths, session formats, client matrix and portable regressions | Indexed sessions and paths |
| History | `bun run test:history` | Collection, reads, indexing, transfers, office and web imports, Pi and Pi Roam history | Pi and Pi Roam history, native CLI history and Skills |
| Platform | `bun run test:platform` | Filesystem, launchers, session discovery and sandbox paths | Filesystem, launchers, session discovery and file identity |

The [test lists](scripts/test-suites.ts) are shared with CI. Linux runs the groups on Node 24 and repeats History with Node 26 for SQLite compatibility. The native macOS dispatch runs the native corpus instead of the Node 26 repeat. The DSH receipt test in History needs a prepared `CAPSULE_DSH_RUNTIME` and skips when it is absent.

Use `bun scripts/pr-plan.ts origin/dev` with the PR base ref to preview the groups for committed changes. The [path rules](scripts/pr-plan.ts) cover directories and individual files that have yet to move. Test files inherit their group from the test lists. The sandboxed History group discovers `test/history-*.test.ts` automatically. Windows and unsandboxed unit tests use explicit lists. Renames count both paths. Unclassified changes, empty or unavailable diffs, pushes and manual runs select all groups. For a PR, CI runs the union of the affected groups.

| Change | Checks |
| --- | --- |
| Root and integration READMEs, installation, contributing or security guide, ordinary Markdown under `docs/` | `check:docs` alone, with no build or Windows jobs |
| History or browser | Quality and History, including Node 26 |
| Migration | Quality and Migration, including two-way archive exchange |
| Windows sandbox rebuild | Quality and Platform, including Windows sandbox rebuild |
| Host setup and executable discovery | Quality, Core and Platform |
| SQLite snapshots for indexed sessions | Quality, Migration, History and Platform |
| CLI help and display | Quality and Core |
| CLI argument parsing | Quality, Core, Migration and History |
| Source restoration | Quality, Core and Migration |
| Interactive recall (including its worker) and Skill instructions | Quality, Core and History |
| Shared code such as filesystem and compression utilities, session format specifications, build tools or workflows | All groups |

Code checks run the selected groups on Linux and the Windows matrix. Quality checks that changes to sources imported directly by a PR test select that test's group. Include callers through the CLI and other indirect dependencies in the path rules too. When moving a file, map its destination before dropping the old entry.

The **PR Gate** summary lists each group and the platform jobs. Only checks excluded by the plan may be skipped. A failed, cancelled, skipped or missing required result fails the gate. Check the first failing step before investigating dependent jobs marked as skipped. Local `check:pr` covers one host. The hosted checks below also exercise packaging, sandbox provisioning and cross-OS transfers.

### Platform checks

To exercise [native Windows migration](INSTALL.md#native-windows) locally, use Git and Node 24 after building. Run `node scripts/migration-smoke.mjs send outgoing` with a new output directory. Run `node scripts/migration-smoke.mjs receive outgoing` on the same machine or copy only that directory to a second built checkout. The fixtures use temporary profiles.

CI tests the npm package in PowerShell, indexes history under long paths and runs local migrations on Windows Server 2022 and 2025 with Node 22.13.0 and 24. The Windows Server 2025 job with Node 24 publishes the Windows archives for exchange with Linux (macOS for a native dispatch). The Windows receiver also checks native Codex resume without sending a turn.

The separate `windows-rebuild` job uses a disposable Windows Server 2025 runner and Node 24. It checks the unconfigured case, provisions the pinned SRT backend without a profile grant, runs [the synthetic rebuild test](scripts/windows-rebuild-smoke.mjs) and removes the test sandbox. To repeat the test on a prepared [Windows rebuild host](INSTALL.md#optional-native-windows-rebuild), run `node scripts/windows-rebuild-smoke.mjs`. Routine development checks require no Windows account or firewall changes.

The [archive smoke test](scripts/migration-smoke.mjs) covers all 16 combinations of Codex, Claude Code, Pi and DSH, including recapture. DSH checks stop at the plugin queue. Record Wine runs separately from native Windows results and distinguish reopening a conversation from sending a model turn. Keep the [benchmark matrix](docs/MIGRATION-MATRIX.md) reproducible from its frozen reports.

For the full Linux or macOS suite, prepare the pinned runtimes with `bun run dev:setup`, build the DSH native addon and set `CAPSULE_CODEX_BIN` as described in the [regression corpus guide](test/regression-corpus/README.md) and [native CI job](.github/workflows/ci.yml).

## Before opening a PR

1. Rebuild and run `bun run check:pr` or run `bun run check` with the relevant tests and `bun run test:unit`. For changes to capture, projection or restore, run the affected sandbox cases. Use the [PR template](.github/PULL_REQUEST_TEMPLATE.md) to report commands, versions, pass/fail/skip counts and platforms still awaiting verification.
2. Use only synthetic data in committed tests, logs, workspaces and archives. Generate temporary directories at runtime. Check the entire diff for absolute paths, credentials and real session content. Stage new documents before running `bun run check:static` so Git-based checks include them. Require zero path findings and run `cap audit ./example.capsule` before sharing any synthetic archive. See [Security](SECURITY.md).
3. Follow [Adding a harness](docs/ADDING-A-HARNESS.md) for adapter changes. Keep per-host behavior in [session formats](docs/session-formats/README.md). Document the exact host version and distinguish synthetic readback, native reopen and actual continuation. Update [README](README.md), [中文说明](README.zh-CN.md) and [installation instructions](INSTALL.md) when their user-facing advice changes.
