# Capsule for Pi

In Agent, ask “Use cap to collect chats on this computer.” You’ll see which coding and office clients were included, how many local office accounts were found and, on a desktop, an optional link for ChatGPT, Gemini and Doubao. Open it within five minutes or ask a follow-up like “Which project had this same timeout last week?”

## Manual setup and shortcuts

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

Pi’s `@` file completion also works here, for example `/cap load @"team review.capsule" --attach .`. If any file in the archive collides with an existing local file, Capsule stops without overwriting anything.

## Collect conversation history

Run `/cap history --status` to check the last local collection. Use `/cap recall` to choose SSH hosts to include alongside this computer (coding clients only on remote hosts) or `/cap recall --local` for the eight local clients. Select a mix with `/cap recall --harness pi,workbuddy`. The receipt shows where private plaintext JSONL was written and which sources had gaps. Only a short receipt goes to the next model turn.

Use `/cap history` to browse, `/cap history "cache" --role user` to search locally and `/cap history --session <id>` to read a result. These commands work offline.

## Save, export, or share a workflow

Before saving a large repo, run `/cap plan` to preview logical bytes and large files (`>= 64 MiB`) without writing store objects (add `--resources <dir>` for an external data folder). `/cap plan --estimate-cas` estimates new deduplicated object bytes—see [workspace policy](../../docs/WORKSPACE-POLICY.md).

```text
/cap save -t travel
/cap images
/cap export travel -o "~/Desktop/travel.capsule"
```

`/cap save` snapshots your conversation and workspace into `~/.capsule/store` (defaulting to the current session ID if omitted; pass `-w git|used|none|all` for workspace scope, and `-c text|calls|full`, `-s none|local|auto`, or `-p keep|remap|mask` to control chat depth, skills, and paths independently). `/cap export` writes a self-contained `.capsule` archive from an existing image.

To share a clean workflow with teammates, run `/cap save --share -t reviewer -o "~/Desktop/reviewer.capsule"`: Capsule keeps answered exchanges, masks personal home directory names, Git remotes, and long hex IDs in the copy, audits the result, and shows any warnings in the receipt. Run `/cap audit "~/Desktop/reviewer.capsule"` for details and skim the kept turns before sending.

## Restore elsewhere or hand off to another client

```text
/cap load travel --into ./trip
/cap move --to codex
```

`/cap load travel --into ./trip` materializes a fresh workspace copy and switches Pi into the restored session (use `--here` to keep current files in place). `/cap move --to codex` (or `--to dsh` / `--to claude`) keeps your project directory in place, registers a native session in the target client, and prints how to open it.

## Branch or share selected turns

```text
/cap fork travel --ref experiment
/cap save --from travel --share --turns 1,3-5 -o "~/Desktop/lesson.capsule"
```

`fork` creates a child image reference without disrupting your main branch (`--into` / positional `<dir>` opens a copy in a new directory). `save --from ... --share` derives a smaller shareable image from selected turns and audits it before reporting the receipt.

## Transfer across stores and machines

```text
/cap push travel --to ./shared-store
/cap pull travel --from ./shared-store
/cap load travel --into ./continued
```

`push` and `pull` transfer only missing content-addressed objects across local stores, `ssh://` hosts, or HTTP registries (`cap serve`).

## Setup, storage & help

Run `/cap setup` once (or `cap setup` from a terminal) to install companion skills (`$cap` in Codex, `/cap` in Claude Code and Antigravity). Override the store location per command with `--store <dir>` (quote paths with spaces) or globally via `CAPSULE_STORE`. Run `/cap help` (or `/cap help --all`) for the full command reference. Every Capsule operation runs locally and deterministically using zero model tokens.
