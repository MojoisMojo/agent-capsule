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

To exercise [native Windows migration](INSTALL.md#native-windows) locally, use Git and Node 24 after building. Run `node scripts/migration-smoke.mjs send outgoing` with a new output directory. Run `node scripts/migration-smoke.mjs receive outgoing` on the same machine or copy only that directory to a second built checkout. The fixtures use temporary profiles.

CI tests the npm package in PowerShell, indexes history under long paths and runs local migrations on Windows Server 2022 and 2025 with Node 22.13.0 and 24. The Windows Server 2025 job with Node 24 publishes the Windows archives for exchange with Linux (macOS for a native dispatch). The Windows receiver also checks native Codex resume without sending a turn.

The separate `windows-rebuild` job uses a disposable Windows Server 2025 runner and Node 24. It checks the unconfigured case, provisions the pinned SRT backend without a profile grant, runs [the synthetic rebuild test](scripts/windows-rebuild-smoke.mjs) and removes the test sandbox. To repeat the test on a prepared [Windows rebuild host](INSTALL.md#optional-native-windows-rebuild), run `node scripts/windows-rebuild-smoke.mjs`. Routine development checks require no Windows account or firewall changes.

The [archive smoke test](scripts/migration-smoke.mjs) covers all 16 combinations of Codex, Claude Code, Pi and DSH, including recapture. DSH checks stop at the plugin queue. Record Wine runs separately from native Windows results and distinguish reopening a conversation from sending a model turn. Keep the [benchmark matrix](docs/MIGRATION-MATRIX.md) reproducible from its frozen reports.

Use Linux or macOS for the sandbox suite. Install ripgrep and enable the system sandbox. Linux also needs `bwrap` and `socat`. For the full suite, prepare the pinned runtimes with `bun run dev:setup`, build the DSH native addon and set `CAPSULE_CODEX_BIN` as described in the [regression corpus guide](test/regression-corpus/README.md) and [native CI job](.github/workflows/ci.yml).

Edit [the shared Recall guide](skills/agent-capsule/recall/README.md) and run `bun scripts/sync-recall.ts` to refresh the standalone Skill and marketplace copies. Commit those files together. `bun run check:static` checks that the copies match. Keep client-specific permissions in the Skill or plugin entry point.

## Before opening a PR

1. Rebuild and run `bun run check` and the relevant tests. Linux and macOS contributors should also run `bun run test:unit`. For changes to capture, projection or restore, run the affected sandbox cases. Use the [PR template](.github/PULL_REQUEST_TEMPLATE.md) to report commands, versions, pass/fail/skip counts and platforms still awaiting verification.
2. Use only synthetic data in committed tests, logs, workspaces and archives. Generate temporary directories at runtime. Check the entire diff for absolute paths, credentials and real session content. Stage new documents before running `bun run check:static` so Git-based checks include them. Require zero path findings and run `cap audit ./example.capsule` before sharing any synthetic archive. See [Security](SECURITY.md).
3. Follow [Adding a harness](docs/ADDING-A-HARNESS.md) for adapter changes. Keep per-host behavior in [session formats](docs/session-formats/README.md). Document the exact host version and distinguish synthetic readback, native reopen and actual continuation. Update [README](README.md), [中文说明](README.zh-CN.md) and [installation instructions](INSTALL.md) when their user-facing advice changes.
