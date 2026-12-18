# Contributing to Agent Capsule

Contributions of bug fixes, documentation improvements, new harness integrations, and feature proposals are welcome. Before starting work, search [existing issues](https://github.com/agentcapsule/agent-capsule/issues) and open an issue to align on scope for larger changes.

## Quick setup and common commands

Requirements: Git, Node.js 22+, and Bun 1.4+ (CI runs Node.js 24 and Bun 1.4.5). On Linux, install `bwrap` and `socat` for sandboxed tests.

```sh
# 1. Install dependencies and build lib/
bun install --frozen-lockfile
bun run build

# Or reuse cached .cache/runtimes/ without reinstalling upstream runtime deps (CI mode)
CAPSULE_DEV_SETUP_SKIP_DEPS=1 bun run build

# 2. Run the CLI from source
bun run cap --help

# 3. Run checks and tests
bun run check          # tsc, doc/format checks, public-path audit, portable corpus
bun run test           # full test suite
bun run test:corpus    # full regression corpus with native host tools
```

`bun run build` fetches and caches the Pi and DeepSeek Harness (DSH) source revisions pinned in [runtime-pins.json](runtime-pins.json) under `.cache/runtimes/`. Run `bun run dev:setup` to prepare those sources and their runtime dependencies separately. `lib/`, `.cache/`, and `node_modules/` are Git-ignored.

## Branch and pull request workflow

1. Fork [agentcapsule/agent-capsule](https://github.com/agentcapsule/agent-capsule), clone your fork (`origin`), and add `upstream`:

   ```sh
   git remote add upstream https://github.com/agentcapsule/agent-capsule.git
   git fetch upstream dev
   git switch -c feat/short-description upstream/dev
   ```

2. Keep commits focused and use Conventional Commits (for example, `fix(dsh): ...`, `feat(cli): ...`, `docs: ...`).
3. Update user-facing documentation in sync when behavior changes—both [README.md](README.md) and [README.zh-CN.md](README.zh-CN.md), plus [INSTALL.md](INSTALL.md) when setup or upgrade steps are affected.
4. Rebuild `lib/` and run `bun run check` plus relevant tests before pushing.
5. Push to your fork and open a pull request targeting `agentcapsule/agent-capsule:dev` (`main` tracks releases). Use the PR template to summarize changes and report exact verification results and limitations.

See [labels.yml](.github/labels.yml) for the triage labels used across issues and pull requests.

## Testing and privacy hygiene

- **Synthetic fixtures only**: Committed tests, fixtures, transcripts, and `.capsule` archives must use entirely synthetic sessions, workspaces, IDs, paths, and tool outputs. Never commit real user sessions, private project files, machine-specific absolute paths, or credentials.
- **Public-path audit**: `bun run check` enforces `bun scripts/check-public-paths.ts` with zero findings. Always review your diff for leaked paths, tokens, or private content.
- **Sandboxed execution**: Use the repository's isolated test runners and temp profiles. See the [regression corpus guide](test/regression-corpus/README.md) for reproducing incidents and when native host checks apply.
- **Archive audit**: Run `cap audit-share ./example.capsule` before sharing any synthetic capsule archive. See [SECURITY.md](SECURITY.md) for privacy boundaries.

## Adding or adapting a harness

See [Adding a harness to Capsule](docs/ADDING-A-HARNESS.md) for adapter interfaces, capability declarations, and acceptance tests, and check the [migration matrix](docs/MIGRATION-MATRIX.md) and [session-format specs](docs/session-formats/README.md) for existing coverage.

When changing session discovery, capture, sanitization, or projection, update the corresponding session-format spec and state the exact harness versions and capabilities verified (including whether native reopen and continuation were exercised).
