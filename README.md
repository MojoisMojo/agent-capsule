[English](README.md) | [简体中文](README.zh-CN.md)

<div align="center">
  <img src="docs/assets/logo-mark.svg" width="64" height="64" alt="">
  <h1>Agent Go</h1>
  <p><strong><code>docker commit</code> and <code>git push</code> for stateful AI agents.</strong></p>
  <p>Take a working session, its tool history and its Git workspace across Claude Code, Codex CLI, DeepSeek Harness and Pi.</p>
  <p><code>0 migration tokens</code> · <code>4 harnesses · 16 routes</code> · <code>SHA-256 / Gear CDC</code> · <code>macOS / Linux</code> · <a href="LICENSE">MIT</a></p>
  <p><a href="docs/product/index.html">Product page</a> · <a href="docs/MIGRATION-MATRIX.md">Capability matrix</a> · <a href="docs/REGISTRY-PROTOCOL-V1.md">Registry protocol</a> · <a href="docs/BUILTIN-TOOL-DIALECTS.md">Tool dialects</a></p>
</div>

<p align="center"><picture>
  <source media="(max-width:552px)" srcset="docs/assets/demos/demo-quota-failover-compact.svg">
  <img src="docs/assets/demos/demo-quota-failover.svg" width="880" alt="Claude quota failover to Codex and DSH">
</picture></p>

## Move your current session in three lines

Run these from a project with a completed session. Point the first command at your downloaded release archive. Agent Go finds the latest eligible session and prints the receiving Codex resume command.

```sh
npm install -g ./agent-go-1.0.0.tgz
agent-go save
agent-go migrate --to codex
```

For one-off use, run `npx --yes --package=./agent-go-1.0.0.tgz agent-go doctor`. The Bun equivalent is `bun x --package ./agent-go-1.0.0.tgz agent-go doctor`.

## Try a pre-warmed agent in 10 seconds

Start with four rounds of worked feedback, one project skill and its worksheet. Choose a harness in **Starter agents** on the product page to copy a command for that site's origin. To try the same Hub locally, run the server from the checkout, then run the second line in another terminal beside an existing paper directory.

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs/product
agent-go clone http://127.0.0.1:8000/hub/systems-paper-reviewer --attach ./my-paper --target claude
```

Choose `tdd-bug-hunter`, `systems-paper-reviewer` or `safe-refactor-architect`. The receiver checks the archive size, SHA-256 and image root. Attach stops on a file conflict by default. [Static Hub protocol and publishing](docs/STATIC-HUB.md)

## Why Agent Go?

Fifty turns into a repair, the useful state is scattered across the conversation, rejected fixes, tool results, active skills and staged changes. Close the laptop or switch harnesses and a chat export leaves you reconstructing the project by hand. Agent Go checkpoints a completed turn locally, then restores it where the next tool call will run. Capture and transfer never ask a model to read or summarize the session.

## The mental model

A skill is a recipe, like a `Dockerfile`. A saved Agent Image captures what happened after you started working, like `docker commit`. A named ref lets you push the resulting graph and pull it elsewhere.

| | Skill / prompt | Raw chat export | Agent Image |
|---|---|---|---|
| Creation effort | Author and maintain instructions | Export or copy the transcript | Save a completed turn |
| Live feedback | Encode corrections by hand | Corrections remain in the text | Ordered turns, tool results and selected skills |
| Cross-harness execution | Bring compatible tools and files | Reconstruct the target session | Native adapters rewrite supported tool histories |
| Migration tokens | Copying the file costs zero | Copying costs zero; model-based reconstruction consumes tokens | Zero model calls throughout migration |
| Incremental bandwidth | Depends on file distribution | Depends on the export format | Transfer missing content-addressed objects |
| Private file stripping | Choose what to package | Review the exported text separately | Select turns and paths, then audit the reachable graph |

## Three workflows

### 1. Switch harnesses mid-fix

Codex CLI locates a slug formatter bug, applies a patch and stages it. Pi resumes at that checkpoint, fixes the second file and writes a regression test. DeepSeek Harness picks up Pi’s **new checkpoint**, runs the tests and checks both Git diffs. The opening recording follows a separate native session interrupted by Claude HTTP 429. Codex and DSH each recover its pending request and task list. Each host runs its own built-in tools. [Terminal transcript](docs/assets/demos/README.md#cross-harness-relay) · [Two-way relay report](docs/reports/tri-harness-relay.md)

### 2. Close the laptop. Push the delta.

After the quickstart below, set `REGISTRY` to a running Agent Go HTTP registry. The first push seeds it. Subsequent pushes negotiate missing SHA-256 objects. Run the pull and load on the receiving machine with its own writable `DEMO` directory.

```sh
agent-go push checkpoint --store "$DEMO/store" --to "$REGISTRY" --ref checkpoint
agent-go pull checkpoint --from "$REGISTRY" --store "$DEMO/received" --ref checkpoint
agent-go load checkpoint --store "$DEMO/received" --into "$DEMO/desk" --target pi
```

<p align="center"><picture>
  <source media="(max-width:552px)" srcset="docs/assets/demos/demo-warm-push-compact.svg">
  <img src="docs/assets/demos/demo-warm-push.svg" width="880" alt="Incremental workspace transfer and receiver restore">
</picture></p>

For direct transfer, use an `ssh://user@host/absolute/store` destination with `sync` or `migrate`. For offline delivery, create one `.agb` file, optionally relative to a base the receiver already holds. [Terminal transcript](docs/assets/demos/README.md#cross-device-sync) · [Registry, SSH and bundle protocol](docs/REGISTRY-PROTOCOL-V1.md)

### 3. Share the review workflow. Keep the draft.

Keep the turn where a mentor corrected the review order. A skeleton carries project instructions and explicitly selected scaffolding. Later editing turns and the mentor’s private draft can stay behind.

```sh
agent-go distill checkpoint --store "$DEMO/store" --ref teaching --turns 1 --workspace-mode skeleton
agent-go audit-share teaching --store "$DEMO/store"
agent-go bundle create teaching --store "$DEMO/store" --public -o "$DEMO/teaching.agb"
```

<p align="center"><picture>
  <source media="(max-width:552px)" srcset="docs/assets/demos/demo-mentor-distill-compact.svg">
  <img src="docs/assets/demos/demo-mentor-distill.svg" width="880" alt="Selecting a teaching turn, auditing its closure and attaching to an existing paper">
</picture></p>

The recipient imports the bundle and attaches it to an existing project. Attachment creates a new session identity. The default conflict policy stops before overwriting an existing file. The public gate also accepts a private deny-list for manuscript phrases. [Terminal transcript](docs/assets/demos/README.md#mentor-distillation) · [Distillation, audit and attach](docs/WORKFLOW-SHARING.md)

## 30-second quickstart

**Standalone CLI.** Install the release tarball with Node.js 22+ or Bun 1.4+. Pick one package manager.

```sh
npm install -g ./agent-go-1.0.0.tgz
# or
bun add -g ./agent-go-1.0.0.tgz
```

From a project with a completed Pi, DSH or Codex session:

```sh
agent-go doctor
agent-go sessions
agent-go save checkpoint
agent-go load checkpoint --to codex
```

The last command prints the exact resume command with an isolated Codex home. By default, save selects the most recent completed turn for the project. Use `--harness pi` to narrow the source, `--pick` to choose interactively, or `--strict-single` to require exactly one match in a script. The store and new restore directories live under `${AGENT_GO_HOME:-~/.agent-go}`. The bundled readers also support an explicit upstream checkout via `--runtime`.

| Platform | Installation and verification |
|---|---|
| macOS x64 | Bun CLI and native Pi / DSH installs tested. Cross-host tool continuation verified. |
| macOS arm64 | Use arm64 Bun for the CLI and arm64 Node.js for Pi / DSH. The package inspection covers this path. Native tool continuation was tested on Intel Macs. |
| Linux x64 | Same checkout and tarball commands. Cross-host tool continuation verified on Linux x64. |

**Native `/go`.** Choose the command for your harness from the checkout or extracted package directory, then reopen the harness. Native verification used Node.js 24, Pi 1.5.2 and DSH 0.2.2-rc.3. [Installation and architecture checks](docs/reports/install-platforms.md)

```sh
pi install "$PWD"
dsh plugin --profile tui add "$PWD"
```

```text
/go plan
/go save checkpoint
/go migrate --target codex
/go status
```

**Try it without a model account.** Run the block from the repository or extracted package root after installing the CLI. The fixture creates a one-turn Codex 0.135.0 rollout, a project with private notes and a second project with an existing paper. The two stores simulate independent machines.

<!-- quickstart:begin -->
```sh
DEMO="$(mktemp -d "${TMPDIR:-/tmp}/agent-go.XXXXXX")"
bun examples/quickstart/setup.ts "$DEMO"
agent-go save --harness codex --session "$DEMO/rollout.jsonl" --workspace "$DEMO/project" --store "$DEMO/store" --ref checkpoint
agent-go load checkpoint --store "$DEMO/store" --into "$DEMO/restored" --target codex
agent-go fork checkpoint --store "$DEMO/store" --ref experiment
agent-go migrate experiment --store "$DEMO/store" --to "$DEMO/peer" --into "$DEMO/pi" --target pi
agent-go distill checkpoint --store "$DEMO/store" --ref review --turns 1 --workspace-mode skeleton
agent-go load review --store "$DEMO/store" --attach "$DEMO/paper" --target dsh --on-conflict fail
```
<!-- quickstart:end -->

The original student file is `$DEMO/paper/draft.md`. The attached project also gains `AGENTS.md`. Each load prints a recovery receipt with the session path and workspace. To capture your own session, use a completed rollout from the pinned Codex CLI or use `/go save` in Pi or DSH. [Codex resume and isolated configuration](docs/reports/codex-migration.md)

## How it works

![Agent Image v1 graph and deterministic restore pipelines](docs/assets/diagrams/architecture-overview.svg)

1. **Two session representations.** The native log preserves host-specific branches, compaction and events. The canonical prompt view carries the effective history a different harness can project. Prompt-view equivalence is tested at the next outbound provider request after path mapping. The target supplies its own tools, permissions and credentials. [Pi](docs/reports/pi-migration.md) · [DSH](docs/reports/dsh-migration.md) · [Codex CLI](docs/reports/codex-migration.md)
2. **Streaming storage and Git.** Gear CDC splits file streams into variable-size chunks. The SHA-256 store reuses unchanged content, including large packfiles. Capture preserves HEAD, refs, objects, the index, active hooks and working files. A linked worktree restores as a self-contained repository. [Streaming engine](docs/STREAMING-ENGINE.md)
3. **Deterministic tool translation.** A Codex single-file addition becomes a native write. A compound patch stays one ordered shell operation with its original call ID and group result. Pi and DSH edit histories can be expressed through Codex `exec_command`. The rewriter pairs results and rebuilds replay envelopes without inference. [Built-in tool contracts](docs/BUILTIN-TOOL-DIALECTS.md)
4. **Explicit workspace policy.** Classify paths as `keep`, `rebuild`, `reference` or `omit`. Streaming UTF-8 sanitation handles credentials across chunk boundaries. Restore records rebuild contracts; an explicit sandboxed rebuild checks input and output hashes. [Workspace policy](docs/WORKSPACE-POLICY.md)

## Verified engineering numbers

![Measured migration, transport, memory and native continuation profiles](docs/assets/diagrams/benchmark-highlights.svg)

| Measurement | Observed result and scope |
|---|---|
| Four-harness coding | **160/160 Replay**, ten tasks × sixteen routes. **12/12 paid Live** on one task with Codex, DSH and Pi as targets, 28/28 legal first-batch calls. Claude targets used the official CLI with loopback Messages. [Route receipts](benchmark/capabilities/four-harness-coding.json) |
| Warm save + push | Local registry, 1 GiB random file, 5,000 small files and 256 turns. Unchanged macOS/Linux x64 runs took 293/212 ms. A small edit and two more turns took 763/499 ms. One observation per condition. |
| Migration inference | **0 model calls, 0 tokens** for capture, conversion and transfer. Live continuation is measured separately. |
| Incremental HTTP push | **19,540 object bytes** in 6 objects, **20,184 request-body bytes** including negotiation. A 64 MiB file and 128 turns were already present; two turns were added. Repeating the push sent 0 object bytes. [Wire counters](benchmark/capabilities/distribution-registry.json) |
| Streaming RSS | **224.95 MiB** sampled process-tree peak during Pi save on macOS x64. Input included 1 GiB of high-entropy file data and 2,000 turns in a 410,603,532-byte native log. [Pressure profile](benchmark/capabilities/streaming-pressure.json) |
| Native coding | **90/90 Replay** across 10 tasks × 9 routes; **9/9 Live** for one task across the same routes. All 24 first-batch Live calls matched the advertised schemas. [Coding receipts](benchmark/capabilities/three-harness-coding.json) |
| Cross-OS continuation | **36/36** macOS x64 ↔ Linux x64 heterogeneous continuations over Registry, SSH and bundle. Real hosts executed native tools against a scripted loopback provider. [Cross-OS report](docs/reports/cross-os-heterogeneous.md) |
| Mentor sharing | **4/4** first receiver requests retained all three rules. The first actual edit followed all three in **3/4** migrated runs and **1/2** in-place DSH controls. [Per-run manuscript checks](docs/reports/mentor-adherence.md) |

[Full capability matrix](docs/MIGRATION-MATRIX.md) · [Context-Bench selection and results](benchmark/README.md) · [Office documents and Personal AI](docs/reports/office-and-personal.md)

Agent Go is [MIT licensed](LICENSE). The vendored Context-Bench questions and fixtures retain their [Apache-2.0 attribution](benchmark/NOTICE.md).
