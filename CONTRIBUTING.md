# Contributing to Agent Capsule

Start with the [architecture and source map](docs/ARCHITECTURE.md). Search [existing issues](https://github.com/agentcapsule/agent-capsule/issues) before proposing a larger change. The repository uses [these labels](.github/labels.yml) for triage.

## Choose a base and PR target

| Work | Start from | Open the PR against |
| --- | --- | --- |
| 1.4 refactoring, integrations and development tooling | `upstream/next/1.4` | `next/1.4` |
| 1.3 maintenance, including 1.3.1 and any 1.3.2 fixes | `upstream/dev` | `dev` |

`main` tracks releases. Maintainers bring fixes from `dev` into `next/1.4` through reviewed sync PRs. Keep this synchronization one-way. Land shared maintenance fixes on `dev` first.

Clone your fork as `origin`. Add the upstream remote once. For a 1.4 change, run the following after the collaboration branch is published.

```sh
git remote add upstream https://github.com/agentcapsule/agent-capsule.git
git fetch upstream next/1.4
git switch --no-track -c feat/short-description upstream/next/1.4
```

For maintenance, substitute `dev` for `next/1.4` in both branch commands. Keep each commit focused and use Conventional Commits. Push the topic branch to your fork and select the matching upstream base in GitHub.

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

Windows support here covers source development. The installed CLI retains the [documented Windows limits](INSTALL.md). Use Linux or macOS for native handoff tests. Install ripgrep and enable the system sandbox. Linux also needs `bwrap` and `socat`. For the full suite, prepare the pinned runtimes with `bun run dev:setup`, build the DSH native addon and set `CAPSULE_CODEX_BIN` as described in the [regression corpus guide](test/regression-corpus/README.md) and [native CI job](.github/workflows/ci.yml).

## Before opening a PR

1. Rebuild and run `bun run check` and the relevant tests. Linux and macOS contributors should also run `bun run test:unit`. For changes to capture, projection or restore, run the affected sandbox cases. Use the [PR template](.github/PULL_REQUEST_TEMPLATE.md) to report commands, versions, pass/fail/skip counts and platforms still awaiting verification.
2. Use only synthetic data in committed tests, logs, workspaces and archives. Generate temporary directories at runtime. Check the entire diff for absolute paths, credentials and real session content. Stage new documents before running `bun run check:static` so Git-based checks include them. Require zero path findings and run `cap audit ./example.capsule` before sharing any synthetic archive. See [Security](SECURITY.md).
3. Follow [Adding a harness](docs/ADDING-A-HARNESS.md) for adapter changes. Keep per-host behavior in [session formats](docs/session-formats/README.md). Document the exact host version and distinguish synthetic readback, native reopen and actual continuation. Update [README](README.md), [中文说明](README.zh-CN.md) and [installation instructions](INSTALL.md) when their user-facing advice changes.
