[English](README.md) | [简体中文](README.zh-CN.md)

<div align="center">
  <img src="docs/assets/logo-mark.svg" width="72" height="72" alt="Capsule emblem">
  <h1>Capsule</h1>
  <p><strong><code>docker commit</code> for Stateful AI Agents — Skills are written; Capsules are lived.</strong></p>
  <p>Seal any live <strong>Claude Code</strong>, <strong>Codex CLI</strong>, <strong>DeepSeek Harness</strong>, or <strong>Pi</strong> session—including conversation history, tool trajectories, active skills, and uncommitted Git work—into a content-addressed <strong><code>.capsule</code></strong>. Open it on another machine, eject into another harness when rate-limited, or attach it to a teammate's repository with <strong>0 LLM tokens</strong>. Every archive is SHA-256 Merkle-verified and audited locally before sharing.</p>
  <p><code>npm i -g agent-capsule</code> · <code>0 LLM Tokens</code> · <code>4 Harnesses · 16 Routes</code> · <code>CAPSULE1 / Gear-CDC</code> · <a href="LICENSE">MIT</a></p>
  <p><a href="docs/product/index.html">Capsule Hub</a> · <a href="docs/MIGRATION-MATRIX.md">Capability Matrix</a> · <a href="docs/REGISTRY-PROTOCOL-V1.md">Registry &amp; Bundle Spec</a> · <a href="docs/BUILTIN-TOOL-DIALECTS.md">Tool-Dialect Compiler</a></p>
</div>

<p align="center">
  <img src="docs/assets/diagrams/capsule-hero-concept.svg" width="1080" alt="An Agent Inside a Capsule — Go Anywhere across Claude Code, Codex CLI, DeepSeek Harness, and Pi">
</p>

<p align="center"><picture>
  <source media="(max-width:552px)" srcset="docs/assets/demos/demo-hero-relay-compact.svg">
  <img src="docs/assets/demos/demo-hero-relay.svg" width="840" alt="Claude Code HTTP 429 rate-limit emergency relay into Codex CLI, Pi, and DeepSeek Harness via cap eject">
</picture></p>

---

## From `SKILL.md` to `.capsule`

A `SKILL.md` file is like a `Dockerfile`: it authors static instructions for a cold session. A **`.capsule`** is like `docker commit`: it seals a **warmed-up agent** after 50 turns of real debugging, human steering, ruled-out dead ends, active skills, and dirty Git state—ready to `open`, `eject`, or `fork` in milliseconds with zero model calls.

<p align="center">
  <img src="docs/assets/diagrams/skill-vs-capsule.svg" width="1080" alt="SKILL.md (= Dockerfile) vs WORKFLOW.capsule (= docker commit)">
</p>

| Dimension | Static Skill (`SKILL.md`) | Raw Chat Dump | Capsule (`.capsule`) |
|---|---|---|---|
| **Analogy** | `Dockerfile` (cold recipe) | Terminal scrollback log | `docker commit` + `git push` |
| **Lived context & feedback** | Must be hand-encoded into prompts | Unstructured text; loses tool pairing | Ordered turns, paired tool calls/results & active skills |
| **Cross-harness continuation** | Manual setup per agent CLI | Manual copy-paste & re-prompting | Deterministic AST compiler across 16 harness routes |
| **Git index & dirty worktree** | Not included | Not included | Exact `HEAD`, staged index & uncommitted files (or `--attach`) |
| **Migration LLM cost** | 0 to copy; burns warm-up tokens | Summarization burns tokens & drops detail | **0 LLM calls, 0 tokens** |
| **Secret & draft protection** | Manual file selection | Manual redaction | Turn slicing (`distill`), `.capsuleignore` & `audit-share` |

---

## 30-Second Quickstart

Install **`agent-capsule`** globally with Node.js 22+ or Bun 1.4+ (exposes both **`capsule`** and the 3-letter **`cap`** alias, plus backward-compatible `agent-go` / `agenti`):

```sh
npm i -g agent-capsule
```

### Switch desktop apps in the same project

Install Capsule once in the receiving DSH Desktop profile with its bundled DSH executable, then reopen the app.

```sh
dsh plugin --profile desktop add agent-capsule
```

Finish the current turn in Codex Desktop. In a terminal at the project root:

```sh
cap sessions
cap eject --to dsh
```

With that folder open in DeepSeek Harness Desktop, the session appears in the left sidebar under the first human prompt. Select it to continue. The CLI prints the session ID and `registered` after the plugin publishes the update. If Desktop is closed, the receipt reads `queued` until the plugin handles the import on startup.

For a separate checkpoint, run `cap pack` followed by `cap open --to dsh`. Use `cap pack --pick 1` to choose a numbered session or pass an ID prefix. The list includes linked Git worktrees, message previews and reasons for skipped sessions. In-place handoff keeps the current files. Check the displayed checkout when switching from a linked worktree with different edits.

Use `cap switch --to pi`, `cap switch --to codex` or `cap switch --to claude` for other receivers. Use `cap open --to pi --into ../continued` for a fresh directory with project files at its root. Use `cap open --to pi --isolated-state` to keep the session and workspace in a private recovery directory. Pass `--json` for machine-readable results.

Installing from a local release tarball works identically (`npm i -g ./agent-capsule-1.0.0.tgz` or `bun add -g ./agent-capsule-1.0.0.tgz`). Run `cap doctor` at any time to verify your local store (`${CAPSULE_HOME:-~/.capsule}/store`) and runtime health. To export a single-file `.capsule` directly, pass `-o`:

```sh
cap pack -o my-work.capsule
cap open my-work.capsule --to pi
```

### 10-Second Try from Capsule Hub

Mount a pre-warmed **Starter Capsule**—complete with worked teaching turns, active `SKILL.md`, and zero-clobber conflict protection—onto an existing folder in one command:

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs/product
cap open http://127.0.0.1:8000/hub/systems-paper-reviewer.capsule --attach ./my-paper --to claude
```

Starter Capsules included in [Capsule Hub](docs/product/index.html#starters): `systems-paper-reviewer.capsule`, `tdd-bug-hunter.capsule`, and `safe-refactor-architect.capsule`. [Static Hub specification](docs/STATIC-HUB.md)

### Native `/capsule` & `/cap` Slash Commands

Install the native plugin inside **Pi** or **DeepSeek Harness** to checkpoint, inspect, or eject without leaving the agent TUI (`/go` remains supported as a silent alias):

```sh
pi install "$PWD"
dsh plugin --profile tui add "$PWD"
```

```text
/cap plan
/cap pack checkpoint
/cap eject --to codex
/cap status
```

### Run Offline Without a Model Account

Execute this self-contained block from a checkout or extracted package root. It synthesizes a completed Codex 0.135.0 rollout, packs it, forks an experiment, ejects into Pi, distills a clean `.capsule` excluding private notes, and attaches it onto a separate manuscript for DeepSeek Harness:

<!-- quickstart:begin -->
```sh
DEMO="$(mktemp -d "${TMPDIR:-/tmp}/capsule.XXXXXX")"
bun examples/quickstart/setup.ts "$DEMO"
cap pack checkpoint --harness codex --session "$DEMO/rollout.jsonl" --workspace "$DEMO/project" --store "$DEMO/store"
cap open checkpoint --store "$DEMO/store" --into "$DEMO/restored" --to codex
cap fork checkpoint --store "$DEMO/store" --ref experiment
cap eject experiment --store "$DEMO/store" --to "$DEMO/peer" --into "$DEMO/pi" --target pi
cap distill checkpoint --store "$DEMO/store" --ref review --turns 1 --workspace-mode skeleton -o "$DEMO/review.capsule"
cap open "$DEMO/review.capsule" --store "$DEMO/peer" --attach "$DEMO/paper" --to dsh --on-conflict fail
```
<!-- quickstart:end -->

---

## Three Killer Workflows

### 1. Rate-Limit Failover Across 4 Harnesses

When **Claude Code** hits `HTTP 429` mid-patch with dirty files in your Git tree, `cap eject --to codex` captures the verified unanswered request, uncommitted edits, and active instructions, compiling them into a native **Codex CLI**, **Pi**, or **DeepSeek Harness** session with **0 migration tokens**. Each receiving harness executes its own native tools (`apply_patch`, `edit`/`write`, `bash`) on the next turn. [Terminal transcript](docs/assets/demos/README.md#capsule-hero-relay) · [Tri-harness relay report](docs/reports/tri-harness-relay.md)

### 2. Sub-Second Cross-Device Sync

Close your laptop and push only missing SHA-256 chunks over HTTP or SSH (`ssh://user@host/abs/store`). On a **1 GiB** workspace with **5,000 files** and **256 turns**, the SQLite stat-cache + Gear-CDC engine completes an unchanged `cap save` + `cap push` in **127 ms** on Apple Silicon (`293 ms` macOS x64, `212 ms` Linux x64) and a 1-file + 2-turn delta in **353 ms** (`0 B` of the 1 GiB file re-read).

```sh
cap push checkpoint --store "$DEMO/store" --to "$REGISTRY" --ref checkpoint
cap pull checkpoint --from "$REGISTRY" --store "$DEMO/received" --ref checkpoint
cap open checkpoint --store "$DEMO/received" --into "$DEMO/desk" --to pi
```

<p align="center"><picture>
  <source media="(max-width:552px)" srcset="docs/assets/demos/demo-hot-sync-compact.svg">
  <img src="docs/assets/demos/demo-hot-sync.svg" width="840" alt="1 GiB workspace sub-second cap save and cap push with warm stat-cache">
</picture></p>

[Terminal transcript](docs/assets/demos/README.md#capsule-hot-sync) · [Registry, SSH & `.capsule` framing](docs/REGISTRY-PROTOCOL-V1.md)

### 3. Mentor-to-Student `.capsule` Distillation

Slice out only the turns where you calibrated an agent's engineering or writing taste (`--turns 1-2`), strip private manuscripts via `--workspace-mode skeleton`, verify zero leaks with `cap audit-share`, and ship a single `teaching.capsule` file (8-byte magic `CAPSULE1`; legacy `.agb` remains readable). Your student or teammate mounts it onto their own repo with `cap open teaching.capsule --attach ./my-paper`:

```sh
cap distill checkpoint --store "$DEMO/store" --ref teaching --turns 1 --workspace-mode skeleton -o "$DEMO/teaching.capsule"
cap audit-share "$DEMO/teaching.capsule"
cap open "$DEMO/teaching.capsule" --store "$DEMO/peer" --attach "$DEMO/paper" --to pi --on-conflict fail
```

<p align="center"><picture>
  <source media="(max-width:552px)" srcset="docs/assets/demos/demo-mentor-capsule-compact.svg">
  <img src="docs/assets/demos/demo-mentor-capsule.svg" width="840" alt="Distilling turns into review.capsule, auditing with 0 findings, and opening with --attach">
</picture></p>

[Terminal transcript](docs/assets/demos/README.md#capsule-mentor-distill) · [Distillation, audit & safe attach](docs/WORKFLOW-SHARING.md)

---

## Systems Architecture

<p align="center">
  <img src="docs/assets/diagrams/architecture-overview.svg" width="1080" alt="Inside a Capsule: SHA-256 Merkle CAS graph and 4x4 tool-dialect compiler">
</p>

1. **Prompt-View Equivalence & Dual Session Plane.** Every Capsule stores both the lossless native session log (preserving host-specific branches, compactions, and metadata for same-harness open) and a canonical Prompt-View IR. Equivalence is verified at the exact outbound HTTP provider payload after workspace path rebinding. [Pi](docs/reports/pi-migration.md) · [DSH](docs/reports/dsh-migration.md) · [Codex CLI](docs/reports/codex-migration.md)
2. **Gear-CDC Streaming & Source Stat Cache.** Files stream through a content-defined Gear rolling-hash chunker into a zstd-compressed SHA-256 CAS, bounding peak process-tree RSS to **~225 MiB** even on a 1 GiB high-entropy file and 2,000-turn (`410.6 MB`) session log. Racy-safe `(ino, size, mtimeNs, ctimeNs)` indexing skips unchanged payloads completely. [Streaming engine](docs/STREAMING-ENGINE.md)
3. **4×4 Tool-Dialect & Signed-Thinking Compiler.** Translates historical tool calls and paired outputs deterministically across **Claude Code**, **Codex CLI**, **DeepSeek Harness**, and **Pi** (`apply_patch` ↔ `Edit`/`Write`/`bash`, `exec_command` ↔ `Bash`), while preserving opaque cryptographic thinking signatures on native replay and cleanly stripping/adapting them across foreign providers. [Tool-dialect specification](docs/BUILTIN-TOOL-DIALECTS.md)
4. **Explicit Workspace Policy & Rebuild Contracts.** `.capsuleignore` and `.capsule-policy.json` (plus `.agentgo*` fallbacks) classify paths as `keep`, `rebuild`, `reference`, or `omit`, with chunk-boundary credential scrubbing and explicit hash-verified `cap rebuild --sandbox`. [Workspace policy](docs/WORKSPACE-POLICY.md)
5. **`srt` OS Sandbox & Share Audit.** Untrusted rebuilds and verification suites execute inside OS-enforced Seatbelt / bubblewrap (`@anthropic-ai/sandbox-runtime`) with default-deny network and host-write policies. `cap audit-share` scans the full reachable Merkle closure before public export.

---

## Verified Numbers & Capability Matrix

<p align="center">
  <img src="docs/assets/diagrams/benchmark-highlights.svg" width="1080" alt="Capsule verified performance, memory ceiling, and 4-harness matrix">
</p>

| Benchmark / Dimension | Verified Result & Hardware Scope |
|---|---|
| **4-Harness Coding Matrix** | **160 / 160 Replay** (10 tasks × 16 ordered pairs across Claude Code, Codex CLI, DSH, Pi) + **12 / 12 Live** paid API continuations (28/28 schema-valid first-batch tool calls). [Receipts](benchmark/capabilities/four-harness-coding.json) |
| **1 GiB Hot Sync (`save + push`)** | 1 GiB high-entropy file + 5,000 files + 256 turns: **127 ms** unchanged / **353 ms** (+2 turns) on `macOS arm64`; **293 ms** / **763 ms** on `macOS x64`; **212 ms** / **499 ms** on `Linux x64`; **0 B** large-file re-read. [Receipts](benchmark/capabilities/warm-trials.json) |
| **Migration Token Cost** | **0 LLM calls, 0 tokens** across `pack`/`save`, `open`/`load`, `fork`, `eject`/`migrate`, `sync`, `distill`, `push`, `pull`, and `clone`. |
| **Incremental Wire Delta** | **19,540 B** (6 CAS objects; **20,184 B** total HTTP bodies) after appending 2 turns to a 64 MiB + 128-turn checkpoint; **0 B** on idempotent repeat. [Receipts](benchmark/capabilities/distribution-registry.json) |
| **Streaming RSS Ceiling** | **224.95 MiB** peak sampled process-tree RSS (25 ms interval, 768 MiB watchdog) on 1 GiB high-entropy data + 2,000 turns (`410.6 MB` JSONL). [Receipts](benchmark/capabilities/streaming-pressure.json) |
| **Cross-OS & Cross-Arch** | **36 / 36** `macOS ↔ Linux` native tool continuations over `.capsule`/`.agb`, HTTP Registry, and SSH, plus physical `darwin-arm64` & `x64 ↔ arm64` CAS interoperability. [Cross-OS report](docs/reports/cross-os-heterogeneous.md) |
| **Mentor Taste Preservation** | **4 / 4** receiver requests retained all 3 taught rules; **3 / 4** migrated runs followed every rule on the first edit. [Adherence study](docs/reports/mentor-adherence.md) |

See the complete, SHA-256-bound evidence table in **[`docs/MIGRATION-MATRIX.md`](docs/MIGRATION-MATRIX.md)** ([Context-Bench suite](benchmark/README.md) · [Office & Personal AI workflows](docs/reports/office-and-personal.md)).

Capsule (`agent-capsule`) is [MIT licensed](LICENSE). Vendored Context-Bench evaluation tasks retain their [Apache-2.0 attribution](benchmark/NOTICE.md).
