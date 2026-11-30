# Installing Agent Capsule on macOS and Linux

Install the published CLI with Node.js 22 or newer. The installed `cap` and `capsule` executables use the same compiled JavaScript. Users of the source checkout can also run the CLI with Bun 1.4 or newer. [Package manifest](../../package.json)

```sh
npm install -g agent-capsule
cap setup --json
cap doctor --json
```

For a local package build, run `npm pack --ignore-scripts` from the checkout and pass the resulting tarball path to `npm install -g`. The tarball ships prebuilt host integrations. To work directly from source, use the local development installer described in the [installation guide](../../INSTALL.md#test-a-local-checkout).

## Native integrations

| Host | Install | Open |
| --- | --- | --- |
| DeepSeek Harness Desktop | Enable `agent-capsule` in Plugins, or quit Desktop and run `cap setup --dsh-desktop` | Open a project and type `/cap` |
| Codex Desktop or CLI | Run `cap setup --skills` | Open a chat and invoke `$cap` |
| Pi | Run `pi install npm:agent-capsule` | Start or reload Pi, then type `/cap` |

The Pi and DSH packages supply their own host APIs. The pinned Pi 1.5.2 host requires Node.js ≥22.19.0 and the pinned DSH 0.2.2-rc.3 host requires Node.js ≥24.9.0. DSH Desktop provides its own runtime. [Pinned sources](../../src/projection-sources.ts)

## Platform evidence

| Platform | Scope of the recorded run |
| --- | --- |
| macOS x64 | Sandboxed CLI installation and documentation examples, native host continuation, and paired transfers to Linux x64. [Installation receipt](install-receipt.json) |
| Linux x64 | Installed Pi, DSH and Codex resumed across operating systems and ran target-side tools. Sandboxed contributor tests require Bubblewrap and socat. [Cross-OS report](cross-os-heterogeneous.md) |
| macOS arm64 | Physical Apple Silicon at revision `4e9cdcf` verified package installation, native tools and archive attachment. The earlier inspection-only report records the CPU type and archive digests of five dependencies. [Physical-host receipt](../../benchmark/capabilities/darwin-arm64.json) · [Artifact inspection](darwin-arm64-artifacts.json) |

The capability matrix records host, operating system and revision for each claim. The CLI installs without the maintainer sandbox dependency. Install `@anthropic-ai/sandbox-runtime` to run the explicit sandboxed rebuild operation. [Capability matrix](../MIGRATION-MATRIX.md) · [Offline example](../../examples/quickstart/README.md)
