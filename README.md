# Agent Go

[English](README.md) · [简体中文](README.zh-CN.md)

![Keep working when your laptop closes — Mucha-inspired Agent Go product concept](docs/product/assets/product-hero.jpg)

Agent Go saves a working agent session and restores it in another workspace, device, or harness. **Agent migration** is the underlying technology. **Agent Go** is the product and CLI.

Capture conversation history, the effective model view, workspace files, Git state, skills, and selected memory resources. Continue through the target harness's normal session and tool lifecycle. The migration commands make **zero model calls**.

## What you can do

| Command | Operation |
| --- | --- |
| `plan` | Inspect path policies, logical/physical bytes and new CAS estimates |
| `save` | Capture a durable Pi, DeepSeek Harness or Codex CLI session as an agent image |
| `load` | Restore an image into a fresh workspace, with optional cross-harness import |
| `fork` | Branch a saved agent with shared immutable objects and a new session identity |
| `sync` | Transfer missing objects, or watch successive persisted checkpoints |
| `migrate` | Transfer and prepare a target workspace; the standalone CLI can capture the source first |
| `inspect` | Read image metadata and capture reports |
| `rebuild` | Explicitly reconstruct declared caches in srt and verify their hashes |
| `store gc` | Preview collection with `agent-go store gc --store "$STORE" --prune-incoming --dry-run`, then omit `--dry-run` to collect |
| `store fsck / unlock` | Inspect object integrity and recover stale reference locks |

Images use SHA-256 objects, directory trees, chunked files, segmented native logs, and per-message views. Repeated syncs transfer zero object bytes. Git captures retain HEAD, objects, index, refs, reflogs, active hooks, and working files. A linked worktree restores as a self-contained repository.

## Share a working review process

A mentor can teach an agent a review order in conversation, send those teaching turns to a student, and let the student start with their own draft. In this example the first three completed turns contain the instructions. The private manuscript and the later editing turn stay with the mentor.

```sh
STORE="$HOME/.agent-go/reviews"
agent-go distill mentor --store "$STORE" --ref review-template --turns 1-3 --workspace-mode none
agent-go diff mentor review-template --store "$STORE"
agent-go audit-share review-template --store "$STORE" --deny-terms private-phrases.txt
agent-go bundle create review-template --store "$STORE" --public --deny-terms private-phrases.txt -o review.agb
agent-go inspect review.agb
```

Put one private phrase per line in `private-phrases.txt`. The public gate reads every reachable image, including parents, native logs, model-view records and reconstructed workspace files. It reports object identifiers for suspected credentials, personal paths, Git remotes, sensitive names and opaque binary content. A clean detached template can also be published using `agent-go push review-template --store "$STORE" --to "$REGISTRY" --ref review --public --deny-terms private-phrases.txt`.

On the student's machine, run the following with `PAPER` pointing to their existing project. The receipt gives the new session ID, sidecar and activated resources.

```sh
STORE="$HOME/.agent-go/received"
PAPER="$HOME/projects/student-paper"
agent-go bundle unbundle review.agb --store "$STORE" --ref review
agent-go load review --store "$STORE" --target dsh --attach "$PAPER" --on-conflict fail
```

Use `skeleton` and repeated `--include relative/path` options to carry selected templates or verification scripts. `full` captures the workspace according to its existing Git and path policies. `none` retains session state and selected skills. In an attach, `fail` stops at a collision, `backup` moves the original to the recovery sidecar, and `skip-workspace` keeps the recipient's files and activates available skills. The destination project and sidecar must share a filesystem. Inspect an incremental bundle with `agent-go inspect review.agb --store "$STORE"` when that store contains its base.

## Resume a Codex CLI session

The rollout adapter reads completed sessions from the official `@openai/codex@0.135.0` CLI. Set `ROLLOUT` to the session JSONL file and run the capture from its project. Restoration creates an isolated Codex home. Supply receiver credentials through your normal provider configuration in that home.

```sh
STORE="$HOME/.agent-go/images"
agent-go save --harness codex --session "$ROLLOUT" --workspace "$PWD" --store "$STORE" --ref checkpoint
agent-go load checkpoint --target codex --store "$STORE" --into "$PWD/../continued-codex"
receipt="$PWD/../continued-codex/recovery.json"
CODEX_HOME="$(jq -r .codexHome "$receipt")" codex -C "$(jq -r .workspace "$receipt")" resume "$(jq -r .sessionId "$receipt")"
```

[Codex rollout and tool translation](docs/reports/codex-migration.md) · [Office documents and Personal AI](docs/reports/office-and-personal.md)

## Install in your agent

The package ships built Pi and DSH entries with the migration engine. Install this checkout through the package manager of the harness you use. Native entries use the host runtime's `node:sqlite` API, validated with Node.js 24 and Bun 1.4.4.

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
/go distill paper review-template --turns 1-3 --workspace-mode none
/go inspect review-template
/go audit-share review-template
/go diff paper review-template
/go load review-template --attach /absolute/path/to/student-project --on-conflict fail
/go store gc --dry-run
```

`save` captures the current conversation and workspace. Repeating the saved name creates another checkpoint. `load` restores a saved image in a fresh directory. `fork` branches the current working conversation under an unused name. Pi opens the restored session directly. DSH returns a session ID to open from its Sessions list.

The default store is `~/.agent-go/store`. Quote paths containing spaces. Every command accepts `--store DIRECTORY`, and `save` and `fork` accept `--resources DIRECTORY` to include an additional resource directory. Workspace instructions and project skills follow the target harness's normal discovery. Files copied into `resources/` remain available to configure in the receiving resource loader; `/go load` does not add arbitrary resource directories to that loader. Global extensions, skills and model accounts use the receiving installation's configuration.

### Take it to another device or harness

```text
/go sync paper /shared/agent-go-store
/go load paper /absolute/path/to/continued --store /shared/agent-go-store
/go migrate paper /shared/agent-go-store /shared/prepared-agent
```

Transfer the store directory through a shared folder or your file-transfer tool. On the receiving device, run `/go load` against that store. It imports the image into the harness handling the command, including Pi ↔ DSH conversion. `/go migrate` transfers the saved image and prepares a recovery directory. Pi prints the native session file for `pi --session`, and DSH creates a session in Sessions. Add `--target pi` or `--target dsh` to `/go migrate` to prepare another harness's native files.

### Keep using native coding tools

Cross-harness loading rewrites recognized built-in file, search and shell history to the receiving tools. Pi uses `path` for file operations, while DSH uses `file_path`; shell timeout units and read-result line numbering are translated too. Imported edits are represented by the target's native `bash` with a fixed transaction preserving the source editor's matching rules. Replaying that transaction requires `node` on the tool shell's PATH. New edits use the receiving harness's advertised tools.

The saved Todo state appears in the handoff. Source-host operations with no receiving equivalent remain readable, with an audit in `recovery.json`. The source-native log is retained as `source-native.jsonl`. This coding workflow uses the harnesses' native tools without a custom bridge. [Tool dialect specification](docs/BUILTIN-TOOL-DIALECTS.md)

`load` and `migrate` accept `--target-tools read,bash,edit,write` to select an advertised target roster and `--no-tool-rewrite` for dialect debugging. When importing into the current host, native `/go` commands discover its active roster and check explicit names against it. Preparing another harness uses the specified or default target roster. The standalone CLI accepts the same switches; supply `--target-tools` for a target profile that differs from its default roster.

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

## Share a checkpoint across machines

Start a registry at the team endpoint. Set distinct secrets in its environment using `AGENT_GO_REGISTRY_WRITE_TOKEN` and `AGENT_GO_REGISTRY_READ_TOKEN`. The example binds loopback for an HTTPS reverse proxy or SSH tunnel.

```sh
bun run agent-go serve --store /srv/agent-go --host 127.0.0.1 --port 8787
```

On the publishing machine, set `AGENT_GO_REGISTRY_TOKEN` to the write token. On the receiving machine, use a read token. `pull` populates the local store. `clone` also restores into a fresh directory. Open a pulled checkpoint in either harness with `/go load paper-agent ./continued` using the same store.

```sh
bun run agent-go push paper-agent --store ./images --to https://agents.example.org --ref paper-agent
bun run agent-go pull paper-agent --from https://agents.example.org --store ./images
bun run agent-go clone paper-agent --from https://agents.example.org --store ./images --into ./continued
```

With two machines and an SSH login, put `agent-go` and Bun on the remote login PATH. Push, restore remotely, or fetch a remote checkpoint over the existing SSH connection. Native `/go sync` and `/go migrate` also accept the SSH URI in place of a target store.

```sh
bun run agent-go sync paper-agent --store ./images --to ssh://laptop/srv/agent-go --ref paper-agent
bun run agent-go migrate paper-agent --store ./images --to ssh://laptop/srv/agent-go --into /home/me/continued
bun run agent-go sync paper-agent --from ssh://laptop/srv/agent-go --store ./images --ref paper-agent
```

For offline sharing, send a full package once. After another checkpoint, create a delta against the exact image the receiver already has. Retain an immutable SHA or a separate ref for that base.

```sh
bun run agent-go bundle create paper-agent --store ./images -o paper.agb
bun run agent-go bundle create revision-two --store ./images --base paper-agent -o updates.agb
bun run agent-go bundle unbundle paper.agb --store ./received --ref paper-agent
bun run agent-go bundle unbundle updates.agb --store ./received --ref paper-agent
```

Network transfers and imports verify the graph before advancing its ref. Use `--expected absent` for create-only publication, or supply the exact previous root. An interrupted copy reuses completed objects on retry. [Registry, SSH and bundle wire formats](docs/REGISTRY-PROTOCOL-V1.md)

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

The [native coding benchmark](benchmark/native-coding/README.md) maintains ten software maintenance projects across all four Pi/DSH directions, with separate Replay and Live runs. It checks calls against the actual target schemas, runs tests inside srt, and verifies Git staged and working state. A separate 1,000-round probe exercises native `/go save`, `/go load` and immediate recapture under a 768MiB process-tree RSS watchdog. Its memory contract includes the upstream SDK's retained history arrays.

## Technical reports

- [Agent migration on Pi](docs/reports/pi-migration.md)
- [Agent migration on DeepSeek Harness](docs/reports/dsh-migration.md)
- [Cross-device and cross-harness migration](docs/reports/cross-platform-migration.md)
- [Built-in tool dialects and translation contracts](docs/BUILTIN-TOOL-DIALECTS.md)

## Bring your working conversation along

Leave your desk with a paper half edited. Change AI tools after tuning a review workflow. Share a mentor’s prepared writing session so a student can branch it for their own project.

The [user-facing product story](docs/product/README.md) and [Mucha-inspired product concepts](docs/product/index.html) show these situations through phones, laptops and people working together. The page presents interaction concepts. Native commands and the CLI above are the available product entry points.

## License

Agent Go is MIT licensed. The vendored Letta Context-Bench questions and synthetic files use Apache-2.0, with their original license and source attribution in [benchmark/NOTICE.md](benchmark/NOTICE.md).
