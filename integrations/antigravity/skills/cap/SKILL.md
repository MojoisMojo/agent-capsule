---
name: cap
description: List Antigravity sessions in this project, save or export the current or an earlier conversation, move a session to DSH/Codex/Pi/Claude, or attach a .capsule file's rules and skills. 支持“把这个项目接过去”“保存当前对话”“把会话存到桌面”“挂载胶囊”。
---

# Capsule

Launcher: `~/.capsule/bin/cap`

Run the matching `~/.capsule/bin/cap` command directly in the current project with `--json`.

## Rules

1. **Run directly**: Execute the matching `~/.capsule/bin/cap` command as one literal shell command. Do not run `pwd`, `ls`, `mkdir`, `--help`, subshells `$(...)`, or custom shell variables in the same turn as a self-capture.
2. **Current vs new session (`save` / `move`)**: If this conversation already has completed business turns, default to saving or moving the current session up through the last completed turn (`--allow-active-caller-turn`; the native shell supplies the caller identity) unless the user specifies an earlier session. If this is a **new or empty session** (no prior completed business turns, or only earlier `/cap` messages) — or if `--allow-active-caller-turn` fails with `CALLER_NO_HISTORY` — **do NOT self-capture this empty chat and NEVER ask the user to retry `save` on the next turn**. Instead, run `~/.capsule/bin/cap sessions --json` (falling back to `~/.capsule/bin/cap sessions -a --json` if empty), show the candidate sessions, and **ask the user**: (1) which earlier session(s) to save, and (2) which workspace scope (`git`, `used`, `skills`, `none`, or `full`) and destination (local library vs `.capsule` file) they want. If the current turn already edited files, finish this turn first and ask on the next turn.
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
| Save current chat to local library | `~/.capsule/bin/cap save <name> --harness antigravity --allow-active-caller-turn --json` |
| Save & export current chat to Desktop | `~/.capsule/bin/cap save <name> --harness antigravity --allow-active-caller-turn -o "$HOME/Desktop/<name>.capsule" --json` |
| Move current chat to DSH / Codex / Pi / Claude | `~/.capsule/bin/cap move --harness antigravity --allow-active-caller-turn --to <dsh\|codex\|pi\|claude> --json` |
| List Antigravity sessions in this project | `~/.capsule/bin/cap sessions --harness antigravity --json` (add `-a` for all projects) |
| Move or export an earlier session | `~/.capsule/bin/cap move <SESSION_ID> --harness antigravity --to <id> --json` |
| Inspect a `.capsule` archive | `~/.capsule/bin/cap inspect "<file.capsule>" --json` |
| Attach rules & skills from a `.capsule` | `~/.capsule/bin/cap load "<file.capsule>" --to antigravity --attach . --on-conflict fail --json` |
| Distill & share selected turns | `~/.capsule/bin/cap distill <IMAGE_ID> --turns 1,3-4 --workspace-mode none --public -o "$HOME/Desktop/<name>.capsule" --json` |

## Recipes

### Save or export the current chat

Save to the local Capsule image library (`cap images`):

```sh
~/.capsule/bin/cap save my-work --harness antigravity --allow-active-caller-turn --json
```

Save and export a `.capsule` file to Desktop:

```sh
~/.capsule/bin/cap save my-work --harness antigravity --allow-active-caller-turn -o "$HOME/Desktop/my-work.capsule" --json
```

Add `--workspace-mode skeleton` or `--workspace-mode none` when appropriate. Return the saved image name (`ref`) or the exported `archive` path.

### Move the current chat to another app

```sh
~/.capsule/bin/cap move --harness antigravity --allow-active-caller-turn --to dsh --json
```

Use `--to codex`, `--to pi`, or `--to claude` when requested. Report the receiving session ID and, for DSH, `restored.registration.status` (`registered` vs `queued`; use `--dsh-profile web` or `desktop` only when targeting a specific DSH profile).

### Move or export an earlier session

List Antigravity sessions in this project:

```sh
~/.capsule/bin/cap sessions --harness antigravity --json
```

Pick the matching `ready` session (replace `SESSION_ID` with its exact ID):

```sh
~/.capsule/bin/cap move SESSION_ID --harness antigravity --to dsh --json
```

Or export it to Desktop:

```sh
~/.capsule/bin/cap save SESSION_ID my-work --harness antigravity -o "$HOME/Desktop/my-work.capsule" --json
```

### Inspect or attach a `.capsule` file

Inspect an incoming archive locally when asked:

```sh
~/.capsule/bin/cap inspect "$HOME/Desktop/team-agent.capsule" --json
```

Attach a trusted `.capsule` to the current project:

```sh
~/.capsule/bin/cap load "$HOME/Desktop/team-agent.capsule" --to antigravity --attach . --on-conflict fail --json
```

Use the archive path supplied by the user. Antigravity `--attach .` installs captured skills and rules into the workspace and stages a short conversation excerpt as a workspace rule (`contextRule` in JSON); it does not create a native Antigravity session. Tell the user to open a new chat in the project to load it. If a rule or skill conflicts, report the file and ask the user before retrying with `--on-conflict backup`.

### Distill and share selected turns

First capture the conversation into the local library using the active-caller `save` recipe (without `-o`) and read its `image` ID. Then distill the selected turns:

```sh
~/.capsule/bin/cap distill IMAGE_ID --turns 1,3-4 --workspace-mode none --public -o "$HOME/Desktop/my-workflow.capsule" --json
```

Use `--workspace-mode skeleton --include <path>` to include specific project templates, and `--deny-terms <file>` for user-supplied private terms. If the `--public` audit flags findings, report them and revise the selection before exporting. Return the local archive path; ask before sharing a private archive.
