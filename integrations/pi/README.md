# Capsule for Pi

Install `agent-capsule` with Pi’s package manager to get the `/cap` and `/capsule` slash commands inside any Pi chat:

```sh
pi install npm:agent-capsule
```

Restart Pi once after installing (or run `cap setup --pi` if you installed `agent-capsule` globally via `npm`). Built against Pi’s extension API (`>= 1.5.2`).

## Pick up a conversation from another tool

Type `/cap sessions` (or `/cap sessions -a` across all projects) to list recent conversations from Codex, Claude Code, DeepSeek Harness, and Pi, then move one into Pi by row number or ID:

```text
/cap sessions -a
/cap move 1 --to pi
```

Pi switches straight into the imported session with its tools pointed at that project folder (or lets you open it later via `/resume`). To attach a teammate’s `.capsule` file to your current project instead, run:

```text
/cap load "~/Desktop/reviewer.capsule" --attach .
```

If any file in the archive collides with an existing local file, Capsule stops without overwriting anything.

## Save, export, or share a workflow

Before saving a large repo, run `/cap plan` to preview logical bytes and large files (`>= 64 MiB`) without writing store objects (add `--resources <dir>` for an external data folder). `/cap plan --estimate-cas` estimates new deduplicated object bytes—see [workspace policy](../../docs/WORKSPACE-POLICY.md).

```text
/cap save -t travel
/cap images
/cap export travel -o "~/Desktop/travel.capsule"
```

`/cap save` snapshots your conversation and workspace into `~/.capsule/store` (defaulting to the current session ID if omitted; pass `--workspace-mode full|skeleton|none` to control file scope). `/cap export` writes a self-contained `.capsule` archive from an existing image.

To share a clean workflow with teammates, run `/cap share reviewer`: Capsule builds a skeleton image, runs a secret and private-path audit, and writes `~/Desktop/reviewer.capsule`. Skim the kept turns before sending.

## Restore elsewhere or hand off to another client

```text
/cap load travel --into ./trip
/cap move --to codex
```

`/cap load travel --into ./trip` materializes a fresh workspace copy and switches Pi into the restored session (use `--here` to keep current files in place). `/cap move --to codex` (or `--to dsh` / `--to claude`) keeps your project directory in place, registers a native session in the target client, and prints how to open it.

## Branch or distill

```text
/cap fork travel --ref experiment
/cap distill travel --turns 1,3-5 --workspace-mode none --public -o "~/Desktop/lesson.capsule"
```

`fork` creates a child image reference without disrupting your main branch (`--into` / positional `<dir>` opens a copy in a new directory). `distill` extracts selected turns and files into a smaller shareable image.

## Transfer across stores and machines

```text
/cap push travel --to ./shared-store
/cap pull travel --from ./shared-store
/cap load travel --into ./continued
```

`push` and `pull` transfer only missing content-addressed objects across local stores, `ssh://` hosts, or HTTP registries (`cap serve`).

## Setup, storage & help

Run `/cap setup` once (or `cap setup` from a terminal) to install companion skills (`$cap` in Codex, `/cap` in Claude Code and Antigravity). Override the store location per command with `--store <dir>` (quote paths with spaces) or globally via `CAPSULE_STORE`. Run `/cap help` (or `/cap help --all`) for the full command reference. Every Capsule operation runs locally and deterministically using zero model tokens.
