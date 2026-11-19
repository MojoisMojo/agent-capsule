# Install Agent Go from a checkout or tarball

The standalone CLI runs on Bun 1.4.4 or later. Installing into Pi or DeepSeek Harness uses that host's package manager and the JavaScript extensions shipped in Agent Go. Install the CLI separately when you also want the `agent-go` shell command. [Package manifest](../../package.json)

## Standalone CLI

From a source checkout, install its locked dependencies and register its executable. Keep the checkout in place while using the link.

```sh
bun install --frozen-lockfile
bun link
export PATH="$(bun pm bin -g):$PATH"
agent-go --help
```

For an `agent-go-1.0.0.tgz` from the project, start in a directory containing that file. Unpack into a fresh installation directory and keep this directory in place. The package includes both language editions of the quickstart and its example rollout generator.

```sh
mkdir agent-go-install
tar -xzf agent-go-1.0.0.tgz -C agent-go-install
cd agent-go-install/package
bun install --production
bun link
export PATH="$(bun pm bin -g):$PATH"
agent-go --help
```

Run the quickstart from the resulting package directory. Its setup imports only `node:fs` and `node:path`. The six operations work without a model account. The CLI's two bin entries, `agent-go` and the compatibility alias `agenti`, point to the same executable TypeScript file with a Bun shebang. [Quickstart](../../README.md#30-second-quickstart) · [Example source](../../examples/quickstart/setup.ts)

## Install a native command

| Host | From a checkout | From the release tarball |
|---|---|---|
| Pi | `pi install "$PWD"` in the checkout | Run `pi install "$PWD"` inside the extracted `package` directory. Keep that directory in place. |
| DeepSeek Harness | `dsh plugin --profile tui add "$PWD"` in the checkout | Run `dsh plugin --profile tui add "$PWD/agent-go-1.0.0.tgz"` in the directory containing the tarball. |
| Codex CLI | Use the standalone CLI on a completed 0.135.0 rollout. | Use the standalone CLI from the extracted package. |

Restart the installed host and run `/go status`. Pi discovers `lib/pi.js` via `pi.extensions`. DSH loads `lib/dsh.js` through its packaged `cordis.patch.yml`. The host provides the optional Pi or DSH peer dependencies. The tested Pi 1.5.2 host declares Node.js ≥22.19.0. DSH 0.2.2-rc.3 declares Node.js ≥24.9.0. Node.js 24.22.3 supplies `node:sqlite` for both host extensions. [Pi manifest](https://github.com/badlogic/pi-mono/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/package.json) · [DSH source](https://github.com/deepseek-ai/deepseek-harness/tree/39163dd30f703a79079e2d2446545cff3c453738) · [Codex resume](codex-migration.md)

## What ran on each platform

| Platform | Install path | Verification |
|---|---|---|
| macOS x64 | Native Bun for the CLI. Native Node.js for Pi or DSH. | Checkout and unpacked tarball installation under srt. Both languages' quickstarts exercise save, load, fork, migrate, distill and attach. Native host continuation is also covered by the cross-OS suite. |
| Linux x64 | Native Linux Bun for the CLI. Native Linux Node.js for Pi or DSH. Sandboxed tests require `bwrap` and `socat`. | Installed native Pi, DSH and Codex resumed transferred sessions and executed target-side tools. |
| macOS arm64 | Use arm64 Bun and Node.js and the same checkout or tarball instructions. Codex distributes an Apple Silicon executable. | Architecture inspection of five pinned runtime artifacts. Native continuation on Apple Silicon remains unmeasured. |

A fresh pack matched the tested release tarball byte for byte (SHA-256 `5e062e85e87518db50cdc508d0e2e9a042a0420780023195e1b405c99bdbe3ec`). The install run used separate global bin directories for the checkout and tarball. Both packaged README examples then ran in fresh directories with networking disabled. [Sandbox receipts](install-receipt.json) · [Documentation regression](../../test/readme.test.ts)

The 36 cross-harness, cross-OS continuations used macOS x64 and Linux x64. The package's executable, extensions and DSH manifest are source or JavaScript. Platform-specific programs arrive from the runtimes and hosts. The CLI pins `@anthropic-ai/sandbox-runtime` to 0.0.83. macOS sandboxed operations use Seatbelt and Linux uses Bubblewrap. [Cross-OS continuations](cross-os-heterogeneous.md) · [Capability matrix](../MIGRATION-MATRIX.md) · [Dependency lock](../../bun.lock)

### Apple Silicon artifact inspection

For Bun 1.4.4, Codex CLI 0.135.0, ripgrep 1.18.0 and node-pty 1.2.0-beta.15, we verified npm archive integrity, then inspected the actual archived executable or add-on. For Node.js 24.22.3 we checked the archive against its published SHA-256. All five members have a 64-bit Mach-O header with ARM64 CPU type `0x0100000c`. Ripgrep is a DSH search dependency and node-pty supplies its terminal add-on. Each receipt records the archive and member digests, registry source and `executed: false`. [Five artifact receipts](darwin-arm64-artifacts.json)
