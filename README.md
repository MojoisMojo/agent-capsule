# Agent Go

[English](README.md) · [简体中文](README.zh-CN.md)

![Keep working when your laptop closes — Mucha-inspired Agent Go product concept](docs/product/assets/product-hero.jpg)

Agent Go saves a working agent session and restores it in another workspace, device, or harness. **Agent migration** is the underlying technology. **Agent Go** is the product and CLI.

Capture conversation history, the effective model view, workspace files, Git state, skills, and selected memory resources. Continue through the target harness's normal session and tool lifecycle. The migration commands make **zero model calls**.

## What you can do

| Command | Operation |
| --- | --- |
| `plan` | Inspect path policies, logical/physical bytes and new CAS estimates |
| `save` | Capture a durable Pi or DeepSeek Harness session as an agent image |
| `load` | Restore an image into a fresh workspace, with optional cross-harness import |
| `fork` | Branch a saved agent with shared immutable objects and a new session identity |
| `sync` | Transfer missing objects, or watch successive persisted checkpoints |
| `migrate` | Capture, transfer, and restore in one operation |
| `inspect` | Read image metadata and capture reports |
| `rebuild` | Explicitly reconstruct declared caches in srt and verify their hashes |
| `store fsck / unlock` | Inspect object integrity and recover stale reference locks |

Images use SHA-256 objects, directory trees, chunked files, segmented native logs, and per-message views. Repeated syncs transfer zero object bytes. Git captures retain HEAD, objects, index, refs, reflogs, active hooks, and working files. A linked worktree restores as a self-contained repository.

## Install in your agent

The package ships built Pi and DSH entries with the migration engine. Install this checkout through the package manager of the harness you use.

### Pi

```sh
pi install /absolute/path/to/agentmigration
```

Restart Pi, then type `/go help` in a conversation. Pi 1.5.2 is the tested extension API.

### DeepSeek Harness

```sh
dsh plugin --profile tui add /absolute/path/to/agentmigration
```

Use your usual DSH profile and reopen that harness after installation. DSH installs the bundle and adds `/go` to its native command menu. The tested DSH revision is `39163dd`, version `0.2.2-rc.3`.

### Save and continue

These commands work inside either harness.

```text
/go plan
/go save paper
/go load paper /absolute/path/to/continued-paper
/go fork reviewer-response /absolute/path/to/reviewer-response
/go status
```

`save` captures the current conversation and workspace. Repeating the saved name creates another checkpoint. `load` restores a saved image in a fresh directory. `fork` branches the current working conversation under an unused name. Pi opens the restored session directly. DSH returns a session ID to open from its Sessions list.

The default store is `~/.agent-go/store`. Quote paths containing spaces. Every command accepts `--store DIRECTORY`, and `save` and `fork` accept `--resources DIRECTORY` to include an additional resource directory. Workspace instructions follow the target harness's normal discovery. Global extensions, skills and model accounts use the receiving installation's configuration.

### Take it to another device or harness

```text
/go sync paper /shared/agent-go-store
/go load paper /absolute/path/to/continued --store /shared/agent-go-store
/go migrate paper /shared/agent-go-store /shared/prepared-agent
```

Transfer the store directory through a shared folder or your file-transfer tool. On the receiving device, run `/go load` against that store. It imports the image into the harness handling the command, including Pi ↔ DSH conversion. `migrate` transfers the saved image and prepares a recovery directory. Pi prints the native session file for `pi --session`, and DSH creates a session in Sessions. Add `--target pi` or `--target dsh` to prepare another harness's native files.

[Pi extension guide](integrations/pi/README.md) · [DSH plugin guide](integrations/dsh/README.md)

## Standalone CLI

For scripted capture and offline image operations, install [Bun 1.4.4 or later](https://bun.sh) and run from this checkout.

```sh
bun install
bun run agent-go --help
```

`agent-go` is the primary CLI. `agenti` remains a compatibility alias. Existing v1 images retain the same format.

### Prepare a harness runtime

Capture uses an installed upstream source checkout supplied with `--runtime`. The tested versions are pinned below.

| Harness | Version | Source commit |
| --- | --- | --- |
| Pi | 1.5.2 | [90ed3e3](https://github.com/earendil-works/pi/tree/90ed3e3b14b58c48193a467e4d5af035570ce56d) |
| DeepSeek Harness | 0.2.2-rc.3 | [39163dd](https://github.com/deepseek-ai/deepseek-harness/tree/39163dd30f703a79079e2d2446545cff3c453738) |

In each upstream checkout, run `bun install --ignore-scripts`. For Pi, generate model data from its `packages/ai` directory.

```sh
bun catalog/generate.ts --strict --data-only
```

For DSH, build its session-lock addon from the DSH root with Node, N-API development headers, and a C compiler.

```sh
node --import tsx native/system/scripts/build.ts --host-addon-only
```

### Save and resume

Wait for the source session to become idle and flush its persistent state. Select the resource directory containing the instructions, skills, memory files, or configuration used by the session.

```sh
bun run agent-go save \
  --harness pi --runtime /path/to/pi \
  --session /path/to/session.jsonl \
  --workspace /path/to/project --resources /path/to/resources \
  --store /path/to/images --ref paper-agent

bun run agent-go load paper-agent \
  --store /path/to/images --into /path/to/restored
```

The restored directory contains `workspace/`, selected `resources/`, native `state/`, `view.json`, and `recovery.json`. The recovery descriptor provides the session ID, resume path, path mappings, redaction counts, and import transformations.

For Pi, enter the restored workspace and use `pi --session` with the recorded session path. For DSH, point its JSONL persistence backend at the restored `state/` directory and resume the recorded session ID. Authentication comes from the target harness's normal configuration.

DSH capture accepts plaintext and Zstandard-compressed v4 sessions. Pi uses v3 sessions. `--leaf ENTRY_ID` captures a selected Pi branch while retaining the full tree. `--view FILE` accepts a runtime-exported context with a `messages` array for cross-harness projection.

## Branch and move an agent

```sh
bun run agent-go fork paper-agent --store /path/to/images --ref experiment
bun run agent-go load experiment --store /path/to/images --into /path/to/experiment
```

Transfer an image to a filesystem store on a mounted target device. Only missing objects are copied.

```sh
bun run agent-go sync paper-agent \
  --store /path/to/images --to /mounted/target/images --ref paper-agent
```

Capture and synchronize a session as durable turn checkpoints arrive.

```sh
bun run agent-go sync \
  --harness pi --runtime /path/to/pi \
  --session /path/to/session.jsonl --workspace /path/to/project \
  --resources /path/to/resources \
  --store /path/to/images --to /mounted/target/images \
  --ref paper-agent --watch --interval 1000
```

Migrate directly from Pi to DSH. The target assembles its current system prompt and executable tools when resumed, and records history transformations in `recovery.json`.

```sh
bun run agent-go migrate \
  --harness pi --runtime /path/to/pi \
  --session /path/to/session.jsonl --workspace /path/to/project \
  --resources /path/to/resources \
  --store /path/to/images --to /mounted/target/images \
  --into /mounted/target/continued --target dsh
```

## Verify a migration

Inspect file selection before saving a large workspace.

```sh
bun run agent-go plan --workspace /path/to/project --large-file-bytes 67108864
```

`plan` reports path-level decisions, matching rules, logical/physical allocation and large files. Workspace policy supports `keep`, `rebuild`, `reference` and `omit`. Add `--estimate-cas --store /path/to/images` to scan sanitized CDC objects and estimate new workspace/resource CAS bytes without writing objects. Both harnesses accept `/go plan --estimate-cas`. File payloads stream through bounded buffers and 256KiB–4MiB content-defined chunks. [Workspace policy](docs/WORKSPACE-POLICY.md) · [Streaming architecture](docs/STREAMING-ENGINE.md)

```sh
bun run agent-go rebuild --recovery /path/to/restored/recovery.json --sandbox
bun run agent-go store fsck --store /path/to/images
bun run agent-go store unlock paper-agent --store /path/to/images
```

Load writes a rebuild contract with lock/output fingerprints. Explicit rebuild uses srt with declared write paths and denied network, then verifies generated outputs. Reference assets retain expected path, size, SHA-256 and offline behavior. Sparse files expose their logical and physical allocation. Native package validation uses Node.js 24, whose built-in SQLite supports store locking and recovery. The standalone CLI uses Bun 1.4.4 or newer.

The suite creates sessions through real Pi and DSH loops, saves through the CLI, restores into fresh directories, compares the next HTTP payload after explicit path mapping, and executes file-modifying tools. It covers compaction, historical branches, forks, cross-harness imports, Git/worktrees, corruption, path containment, credentials, and incremental sync.

```sh
bun run check
AGENT_GO_PI_RUNTIME=/path/to/pi \
AGENT_GO_DSH_RUNTIME=/path/to/deepseek-harness \
bun run test
```

The maintained benchmark contains the 10 easiest and 10 hardest cases under a documented ranking of Letta's public Context-Bench filesystem suite. It exercises Pi → Pi, DSH → DSH, and both cross-harness directions. Deterministic replay checks request and state preservation. Live trials separately record original-question answers before and after migration. [Benchmark, selection method and results](benchmark/README.md)

The 2026-11-15 evaluation passed **80/80 replay migration checks** and **80/80 live migration checks**. Original-question exact match was **34/40** for un-migrated continuations and **71/80** after restoration. One case was repeated with a larger investigation request budget, with the first attempt retained. After adding srt isolation, the full replay rerun passed **80/80**, and the regression suite passed **37 tests and 132 assertions**, alongside TypeScript checking. Model-generated computations launch through srt, with denial probes and missing-backend rejection verified.

The 2026-11-17 capability-matrix and file-preflight increment passed **43 tests and 156 assertions**, TypeScript checking, and native `/go plan` verification in Pi and DSH. The 100 GiB sparse-file trial verifies metadata preflight and file selection. [Capability matrix and measured scopes](docs/MIGRATION-MATRIX.md)

Streaming scale profiles record the 1GiB workspace, 2,000-round migration, 10,000-round Pi/DSH projection, CDC prefix insertion and sandbox cache recovery separately. Reports include source hashes, sampled process-tree RSS, timing, allocation, transfer bytes and native package checks. [Streaming verification evidence](benchmark/capabilities/streaming.json)

## Technical reports

- [Agent migration on Pi](docs/reports/pi-migration.md)
- [Agent migration on DeepSeek Harness](docs/reports/dsh-migration.md)
- [Cross-device and cross-harness migration](docs/reports/cross-platform-migration.md)

## Bring your working conversation along

Leave your desk with a paper half edited. Change AI tools after tuning a review workflow. Share a mentor’s prepared writing session so a student can branch it for their own project.

The [user-facing product story](docs/product/README.md) and [Mucha-inspired product concepts](docs/product/index.html) show these situations through phones, laptops and people working together. The page presents interaction concepts. Native commands and the CLI above are the available product entry points.

## License

Agent Go is MIT licensed. The vendored Letta Context-Bench questions and synthetic files use Apache-2.0, with their original license and source attribution in [benchmark/NOTICE.md](benchmark/NOTICE.md).
