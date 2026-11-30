# Installing Agent Capsule on macOS and Linux

Install the published CLI globally with Node.js 22+ (both `cap` and `capsule` point to the same prebuilt entry point; source-checkout contributors can also run directly on Bun 1.4+—see [package.json](../../package.json)):

```sh
npm install -g agent-capsule
cap setup --json
cap doctor --json
```

To test a locally packed tarball instead, run `npm pack --ignore-scripts` from the repository root and pass the generated `.tgz` file to `npm install -g`. To link your installed clients straight to a live git checkout during development, follow the [local checkout guide](../../INSTALL.md#test-a-local-checkout).

## Client Integrations

| Client | How to Enable | How to Use |
| --- | --- | --- |
| DeepSeek Harness Desktop | Add `agent-capsule` under **Plugins → Add Plugin**, or quit Desktop once and run `cap setup --dsh-desktop` | Open a project and type `/cap` |
| Codex Desktop or CLI | Run `cap setup --skills` (or `cap setup`) | Start a chat and mention `$cap` |
| Pi | Run `pi install npm:agent-capsule` (or `cap setup --pi`) | Restart or `/reload` Pi, then type `/cap` |

Pi and DSH supply their own extension/plugin runtimes at execution time (the pinned Pi `1.5.2` CLI uses Node.js `>= 22.19.0`, the pinned DSH `0.2.2-rc.3` CLI uses Node.js `>= 24.9.0`, and DSH Desktop bundles its own runtime; see [pinned upstream revisions](../../src/projection-sources.ts)).

## Verified Platform Receipts

| Platform | Verified Scope |
| --- | --- |
| **macOS x64** | Sandboxed CLI install, README command walkthroughs, live client continuations, and cross-OS handoffs to Linux x64 ([install receipt](install-receipt.json)). |
| **Linux x64** | Cross-OS resume and native tool execution across installed Pi, DSH, and Codex (`srt` contributor tests use `bwrap` and `socat`; [cross-OS report](cross-os-heterogeneous.md)). |
| **macOS arm64** | Native Apple Silicon verification (`4e9cdcf`) covering package install, live host tools, and `.capsule` attachment, alongside dependency archive inspection ([Apple Silicon receipt](../../benchmark/capabilities/darwin-arm64.json) · [artifact digests](darwin-arm64-artifacts.json)). |

Every matrix row binds the exact client version, OS, architecture, and commit SHA. End-user installs do not pull in `@anthropic-ai/sandbox-runtime`; install it separately only if you want to run `cap rebuild --sandbox`. See the [capability matrix](../MIGRATION-MATRIX.md) and [offline walkthrough](../../examples/quickstart/README.md).
