# Agent Go

[English](README.md) · [简体中文](README.zh-CN.md)

![Agent Go laptop and phone product concept](docs/assets/agent-go-hero.png)

Agent Go saves a working agent session and restores it in another workspace, device, or harness. **Agent migration** is the underlying technology. **Agent Go** is the product and CLI.

Capture conversation history, the effective model view, workspace files, Git state, skills, and selected memory resources. Continue through the target harness's normal session and tool lifecycle. The migration commands make **zero model calls**.

## What you can do

| Command | Operation |
| --- | --- |
| `save` | Capture a durable Pi or DeepSeek Harness session as an agent image |
| `load` | Restore an image into a fresh workspace, with optional cross-harness import |
| `fork` | Branch a saved agent with shared immutable objects and a new session identity |
| `sync` | Transfer missing objects, or watch successive persisted checkpoints |
| `migrate` | Capture, transfer, and restore in one operation |
| `inspect` | Read image metadata and capture reports |

Images use SHA-256 objects, directory trees, chunked files, segmented native logs, and per-message views. Repeated syncs transfer zero object bytes. Git captures retain HEAD, objects, index, refs, reflogs, active hooks, and working files. A linked worktree restores as a self-contained repository.

## Get started

Install [Bun 1.4.4 or later](https://bun.sh), then run from this checkout.

```sh
bun install
bun run agent-go --help
```

`agent-go` is the primary CLI. The `agenti` command remains available as a compatibility alias. Existing v1 images use the same format.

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

The suite creates sessions through real Pi and DSH loops, saves through the CLI, restores into fresh directories, compares the next HTTP payload after explicit path mapping, and executes file-modifying tools. It covers compaction, historical branches, forks, cross-harness imports, Git/worktrees, corruption, path containment, credentials, and incremental sync.

```sh
bun run check
AGENT_GO_PI_RUNTIME=/path/to/pi \
AGENT_GO_DSH_RUNTIME=/path/to/deepseek-harness \
bun test
```

The maintained benchmark contains the 10 easiest and 10 hardest cases under a documented ranking of Letta's public Context-Bench filesystem suite. It exercises Pi → Pi, DSH → DSH, and both cross-harness directions. Deterministic replay checks request and state preservation. Live trials separately record original-question answers before and after migration. [Benchmark, selection method and results](benchmark/README.md)

The 2026-11-15 evaluation passed **80/80 replay migration checks** and **80/80 live migration checks**. Original-question exact match was **34/40** for un-migrated continuations and **71/80** after restoration. One case was repeated with a larger investigation request budget, with the first attempt retained. The regression suite passed **36 tests and 130 assertions**, alongside TypeScript checking.

## Technical reports

- [Agent migration on Pi](docs/reports/pi-migration.md)
- [Agent migration on DeepSeek Harness](docs/reports/dsh-migration.md)
- [Cross-device and cross-harness migration](docs/reports/cross-platform-migration.md)

## Product design

Explore the laptop session library, phone continuation, destination selection, and fork workflow in the [interactive product concepts](docs/design/index.html).

## License

Agent Go is MIT licensed. The vendored Letta Context-Bench questions and synthetic files use Apache-2.0, with their original license and source attribution in [benchmark/NOTICE.md](benchmark/NOTICE.md).
