---
name: cap
description: Save this Claude Code conversation, move sessions between Claude Code and DSH/Pi/Codex, attach a .capsule file, or distill selected turns to share. 支持“保存当前对话”“保存到桌面”“转去 DSH”“接过 DSH/Codex 对话”“挂载胶囊”。
---

# Capsule

Launcher: `~/.capsule/bin/cap`

Run the matching `~/.capsule/bin/cap` command directly in the current project with `--json`.

## Rules

1. **Run directly**: Execute the matching `~/.capsule/bin/cap` command as one literal shell command. Do not run `pwd`, `ls`, `mkdir`, `--help`, subshells `$(...)`, or custom shell variables in the same turn as a self-capture.
2. **Current vs new session (`save` / `move`)**: If this conversation already has completed business turns, default to saving or moving the current session up through the last completed turn (`--allow-active-caller-turn`; pass `--caller-id "${CLAUDE_SESSION_ID}"`, or Capsule falls back to `CLAUDE_CODE_SESSION_ID` / `CLAUDE_SESSION_ID`) unless the user specifies an earlier session. If this is a **new or empty session** (no prior completed business turns, or only earlier `/cap` messages) — or if `--allow-active-caller-turn` fails with `CALLER_NO_HISTORY` — **do NOT self-capture this empty chat and NEVER ask the user to retry `save` on the next turn**. Instead, run `~/.capsule/bin/cap sessions --json` (falling back to `~/.capsule/bin/cap sessions -a --json` if empty), show the candidate sessions, and **ask the user**: (1) which earlier session(s) to save, and (2) which workspace scope (`git`, `used`, `skills`, `none`, or `full`) and destination (local library vs `.capsule` file) they want. If the current turn already edited files, finish the turn first and ask on the next turn.
3. **Workspace scope (`-w` / `--workspace-mode`)**: When saving an earlier session or when scope is ambiguous, ask or confirm the mode:
   - `git` (default inside Git repos): conversation + unpushed commits, staged/unstaged diffs, and filtered untracked files (no personal Git config).
   - `used` (default outside Git): conversation + project instructions/skills + workspace files read or edited in the selected session(s).
   - `skills` (alias `skeleton`): conversation + project instructions and skills (add `--include <path>` for specific files). Use for sharing reusable workflows.
   - `none`: conversation only, no project files or Git. Use when the user only wants the chat or is in a large unrelated directory.
   - `full`: conversation + filtered project files + full offline `.git` history for complete backup or machine migration.
4. **Naming & errors**: Replace `my-work` with a short literal topic slug when the user did not supply a name. If `-o` fails because the file already exists, retry with a new literal filename (e.g. `my-work-2.capsule`). On any non-zero exit, report the exact error reason from `~/.capsule/bin/cap`—never paraphrase it as “身份校验失败” / auth failure, and never tell the user to blindly retry the same failing command.
5. **Bootstrap if missing**: If `~/.capsule/bin/cap` is not installed yet (for example, when this Skill was installed directly from GitHub or a plugin catalog), check whether `cap` is on `PATH`; if neither exists, install Capsule with `npm install -g agent-capsule --no-fund --no-audit` followed by `cap setup --json` (see `INSTALL.md` for `EACCES` or `npmmirror` fallbacks), then run the matching `~/.capsule/bin/cap` command. Do not run install commands in the same turn as a self-capture.

## Quick reference

| Intent | Command |
| --- | --- |
| Save to local library | `~/.capsule/bin/cap save <name> --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" --json` |
| Save & export `.capsule` to Desktop | `~/.capsule/bin/cap save <name> --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" -o "$HOME/Desktop/<name>.capsule" --json` |
| Move this chat to DSH / Pi / Codex | `~/.capsule/bin/cap move --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" --to <dsh\|pi\|codex> --json` |
| List sessions in this project | `~/.capsule/bin/cap sessions --json` (add `--harness <id>`, or `-a` for all projects) |
| Bring another app's session into Claude Code | `~/.capsule/bin/cap move <SESSION_ID> --workspace "<PROJECT>" --to claude --json` |
| Inspect a `.capsule` archive | `~/.capsule/bin/cap inspect "<file.capsule>" --json` |
| Attach a `.capsule` to this project | `~/.capsule/bin/cap load "<file.capsule>" --attach . --to claude --on-conflict fail --json` |
| Distill & share selected turns | `~/.capsule/bin/cap distill <IMAGE_ID> --turns 1,3-4 --workspace-mode none --public -o "$HOME/Desktop/<name>.capsule" --json` |

## Recipes

### Save or export this chat

Save to the local Capsule image library (`cap images`):

```sh
~/.capsule/bin/cap save my-work --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" --json
```

Save and export a `.capsule` file to Desktop:

```sh
~/.capsule/bin/cap save my-work --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" -o "$HOME/Desktop/my-work.capsule" --json
```

Add `--workspace-mode skeleton` or `--workspace-mode none` when appropriate. Return the saved image name (`ref`) or the exported `archive` path.

### Move this chat to another app

```sh
~/.capsule/bin/cap move --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" --to dsh --json
```

Replace `dsh` with `pi` or `codex` when requested. For DSH, report `restored.registration.status`: `registered` means select the new session in the DSH sidebar; `queued` means open DSH Desktop with the Capsule plugin enabled. Use `--dsh-profile web` or `desktop` only when the user targets a specific profile.

### Bring a session into Claude Code

List candidate sessions in the current project (or use `~/.capsule/bin/cap sessions --json` for all non-Claude sessions, or `~/.capsule/bin/cap sessions -a --json` across all projects):

```sh
~/.capsule/bin/cap sessions --harness dsh --json
```

Use `pi` or `codex` for those sources. Pick the latest `ready` matching row (or ask the user if ambiguous), then pass its full `id` and `workspace`:

```sh
~/.capsule/bin/cap move SESSION_ID --workspace "PROJECT" --to claude --json
```

Report `restored.sessionId`, `restored.workspace`, and `claude --resume <SESSION_ID>` as a direct CLI alternative.

### Inspect or attach a `.capsule` file

Inspect an incoming archive when asked:

```sh
~/.capsule/bin/cap inspect "$HOME/Desktop/team-agent.capsule" --json
```

Attach a `.capsule` file to the current project:

```sh
~/.capsule/bin/cap load "$HOME/Desktop/team-agent.capsule" --attach . --to claude --on-conflict fail --json
```

Use `--here` instead of `--attach .` to keep current project files untouched (history only), or `--into <dir>` to create a new workspace. On conflict, report the conflicting path and ask the user before retrying with `--on-conflict backup` or `skip-workspace`. Return the new `restored.sessionId` and `restored.workspace`.

### Distill and share selected turns

First capture the conversation into the local library using the active-caller `save` recipe (without `-o`) and read its `image` ID. Then distill the selected turns:

```sh
~/.capsule/bin/cap distill IMAGE_ID --turns 1,3-4 --workspace-mode none --public -o "$HOME/Desktop/my-workflow.capsule" --json
```

Use `--workspace-mode skeleton --include <path>` to include specific project templates, and `--deny-terms <file>` for user-supplied private terms. If the `--public` audit flags findings, report them and revise the selection before exporting. Return the local archive path; only send it elsewhere when the user asks.

Request from this chat:

$ARGUMENTS
