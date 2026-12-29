# Architecture and specifications

[User guide](USAGE.md) · [中文使用指南](USAGE.zh-CN.md) · [Build from source](#build-from-source)

| Question | Reference |
| --- | --- |
| Where do save, handoff and restore decisions live? | [Architecture and source map](ARCHITECTURE.md) |
| How do I collect ChatGPT and Gemini from a browser? | [Chromium extensions, Safari and ZIP imports](USAGE.md#import-web-chats) · [中文操作指南](USAGE.zh-CN.md#导入网页聊天) |
| What bytes and objects make up a portable `.capsule`? | [Capsule image format v1](CAPSULE-IMAGE-V1.md) |
| What does each harness store, and which parts reach the next request? | [Session formats and image fidelity](session-formats/README.md) |
| How are historical calls rewritten for a different receiver? | [Built-in tool dialects](BUILTIN-TOOL-DIALECTS.md) |
| How are the workspace, resources and conversation captured? | [Streaming engine](STREAMING-ENGINE.md) and [workspace policy](WORKSPACE-POLICY.md) |
| How do images travel between stores? | [Registry protocol v1](REGISTRY-PROTOCOL-V1.md) |
| Which handoffs have been measured? | [Migration matrix](MIGRATION-MATRIX.md) |
| How do I implement a new source or receiver? | [Adding a harness](ADDING-A-HARNESS.md) |
| How do I prepare and publish a release? | [Release guide](RELEASING.md) |

## Build from source

For the 1.4 development branch, use Git, Node.js 24, npm and Bun 1.4.5 on macOS, Linux, WSL2 or native Windows. If you already have a checkout, start at the install step in its root.

```sh
git clone --branch dev https://github.com/agentcapsule/agent-capsule.git
cd agent-capsule
bun install --frozen-lockfile
bun run build
bun run check
```

The build prepares the [pinned runtimes](../runtime-pins.json) under `.cache/runtimes/` and writes `lib/`. To try the CLI without changing your global installation, run `node lib/bin.cjs --help`. To create a package, run `npm pack --ignore-scripts` (`npm.cmd pack --ignore-scripts` in PowerShell). The current package is <!-- package-archive -->`agent-capsule-1.3.1.tgz`.

On Windows, follow the [PowerShell instructions](../INSTALL.md#native-windows). On macOS or Linux, run the core sandbox tests with `bun run test:sandbox -- "$(command -v bun)" test "$PWD/test/core.test.ts"`. To [link this checkout](../INSTALL.md#test-a-local-checkout) to your CLI and detected clients, run `bun run dev:install`. See [platform checks](../CONTRIBUTING.md#build-on-windows-linux-or-macos) for the full test matrix.

Use synthetic sessions for tests and examples. When reporting a bug, include your OS, client version and reproduction steps. Review `cap doctor --report` (`cap.cmd doctor --report` in PowerShell) for private details before sharing any output.
