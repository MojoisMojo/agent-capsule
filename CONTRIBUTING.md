# Contributing to Agent Capsule

Bug fixes, documentation improvements, new harness integrations and feature proposals are welcome. Search [existing issues](https://github.com/agentcapsule/agent-capsule/issues) before opening a new one. For larger changes, open an issue to discuss the scope before starting work.

## Development environment

You need Git, Node.js 22 or newer and Bun 1.4 or newer. The CI reference uses Node.js 24 and Bun 1.4.5. On Linux, install `bwrap` and `socat` for the sandboxed tests.

From your fork's local checkout, install dependencies and build the generated libraries.

```sh
bun install --frozen-lockfile
bun run build
```

The build prepares the Pi and DeepSeek Harness (DSH) source revisions specified in [runtime-pins.json](runtime-pins.json). It fetches and caches them in `.cache/runtimes/`. Run `bun run dev:setup` to prepare those sources and their runtime dependencies separately.

For a source-only build, including when reusing cached runtime checkouts, use the same option as CI to skip installing the upstream runtime dependencies.

```sh
CAPSULE_DEV_SETUP_SKIP_DEPS=1 bun run build
```

This option still fetches and verifies the pinned sources if needed. Native harness tests may require installed runtime dependencies and additional host tools. Keep enough free disk space for the build caches and test workspaces. The generated `lib/`, `.cache/` and `node_modules/` directories are Git-ignored.

Run the CLI directly from a checkout with `bun run cap --help`.

## Branches and pull requests

1. Fork [agentcapsule/agent-capsule](https://github.com/agentcapsule/agent-capsule) and clone your fork. Use `origin` for your fork and `upstream` for the official repository.
2. Create a focused branch from the latest `upstream/dev`.

   ```sh
   git remote add upstream https://github.com/agentcapsule/agent-capsule.git
   git fetch upstream dev
   git switch -c feat/short-description upstream/dev
   ```

   Add the `upstream` remote only once. Use a descriptive branch name such as `fix/session-discovery` or `docs/install-guide`.
3. Make focused commits, update documentation affected by your changes and run the checks below.
4. Push the branch to your fork and open a pull request against `agentcapsule/agent-capsule:dev`.
5. Describe what changed, link any related issue and include the verification results using the pull request template. Note any limitations you encountered.

The [label definitions](.github/labels.yml) cover issue and pull request triage. Issue forms request an initial label, and maintainers apply additional labels based on the issue or pull request. Maintainers create or update the listed labels in GitHub before using them in templates.

## Testing and verification

- Use **entirely synthetic** sessions, workspaces, IDs, paths, tool calls and outputs in committed tests, fixtures, example transcripts and capsule archives. A real incident may motivate a test, but recreate its structure and failure with invented data. Keep real user sessions, private project files, machine-specific absolute paths, credentials and account information out of commits and public test output.
- Use the repository's sandboxed test runner and isolated temporary host profiles. The [regression corpus](test/regression-corpus/README.md) explains how to add a reproducible incident and when the native host checks are needed.
- Rebuild `lib/` locally before validating a change so the packaged entries reflect the current source. Run the required gate before submitting a pull request.

  ```sh
  CAPSULE_DEV_SETUP_SKIP_DEPS=1 bun run build
  bun run check
  ```

  `bun run check` runs the TypeScript check, public documentation and session-format checks, the public-path audit and the portable regression corpus. The public-path audit (`bun scripts/check-public-paths.ts`) must report zero findings. Review the diff for credentials and private content as well.
- Run additional sandboxed tests covering your change. `bun run test:corpus` runs the full regression corpus with its required native host tools. Report the actual tests and platforms you exercised.
- Audit any synthetic capsule archive included in a contribution with `cap audit-share ./example.capsule` before sharing it. See [SECURITY.md](SECURITY.md) for the privacy boundary.

## Adding or adapting a harness

Follow [Adding a harness to Capsule](docs/ADDING-A-HARNESS.md) for the adapter, capability declarations, session format and acceptance tests. Check the [migration matrix](docs/MIGRATION-MATRIX.md) for current support. Update the matching host session-format specification when changing session discovery, capture, sanitization or projection. Document the host versions and capabilities actually verified, including whether native reopen and continuation were exercised.
