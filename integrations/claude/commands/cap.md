---
name: cap
description: Save this Claude Code conversation, package multiple sessions, move sessions between Claude Code and DSH/Pi/Codex, sync images across machines via SSH/remotes, attach a .capsule file, distill selected turns to share, or update Agent Capsule. 支持“保存当前对话”“保存到桌面”“打包多个会话”“推到远程机器”“转去 DSH”“接过 DSH/Codex 对话”“挂载胶囊”“更新 cap”。
---

# Capsule

Launcher: `~/.capsule/bin/cap`

Run the matching `~/.capsule/bin/cap` command directly in the current project with `--json`.

## Rules

1. **Run directly**: Execute the matching `~/.capsule/bin/cap` command as one literal shell command. Read-only Capsule checks (`cap images --json`, `cap image ls --json`, `cap plan --json`, `cap sessions --json`) and the host's native single-turn confirmation popup tool (`AskUserQuestion`) are allowed in the same turn before a self-capture; do not run file writes, `pwd`, `ls`, `mkdir`, `--help`, subshells `$(...)`, or custom shell variables in the same turn as a self-capture.
2. **Current vs new session (`save` / `move`)**:
   - **Non-empty chat**: If this conversation already has completed business turns, default to saving or moving this single current session up through the last completed turn (`--allow-active-caller-turn`; pass `--caller-id "${CLAUDE_SESSION_ID}"`, or Capsule falls back to `CLAUDE_CODE_SESSION_ID` / `CLAUDE_SESSION_ID`) unless the user specifies an earlier session. If `AskUserQuestion` is available, check `~/.capsule/bin/cap images --json` when a tag was given and show one lightweight **Capture preview** confirmation popup in the **same turn** (current session, project, workspace scope, tag/archive, and overwrite vs auto-suffix choice if that image name already exists), then immediately execute `cap save` in the same turn. Otherwise, save directly and report the receipt without adding an extra turn.
   - **New or empty session**: If this is a **new or empty session** (no prior completed business turns, or only earlier `/cap` messages) — or if `--allow-active-caller-turn` fails with `CALLER_NO_HISTORY` — **do NOT self-capture this empty chat and NEVER ask the user to retry `save` on the next turn**. Never quote internal rule phrases or error codes (`do NOT self-capture`, `CALLER_NO_HISTORY`) verbatim to the user; explain naturally that this is a new chat without completed turns yet. Run `~/.capsule/bin/cap sessions --json` (adding `--harness <id>` / `--grep <text>` if the user hinted, falling back to `~/.capsule/bin/cap sessions -a --json` if empty), show the candidate sessions (`#`, `HARNESS`, `UPDATED`, `ID` prefix, and the **verbatim original title / `firstMessage`** — truncate if long, never translate or paraphrase titles; if `skipped` rows are hidden, note that row numbers match the original list), state whether the list is from the **current project** or all projects (`-a`), and **ask the user**: (1) which earlier session(s) to save (when `truncated` is `true` or many sessions exist, mention showing more via `-n 30` / `--grep` / `--harness` / `-a`, pasting/dragging a session link or ID into chat, or running `cap save -i` in terminal for interactive search & multi-select), and (2) which workspace scope (`git`, `used`, `skills`, `none`, or `full`) and destination (local library vs `.capsule` file) they want — letting them reply with just row number(s) to accept defaults. If the current turn already edited files, finish the turn first and ask on the next turn.
3. **Workspace scope (`-w` / `--workspace-mode`)**: When saving an earlier session or when scope is ambiguous, ask or confirm the mode:
   - `git` (default inside Git repos): conversation + unpushed commits, staged/unstaged diffs, and filtered untracked files (no personal Git config).
   - `used` (default outside Git): conversation + project instructions/skills + workspace files read or edited in the selected session(s).
   - `skills` (alias `skeleton`): conversation + project instructions and skills. Use for sharing reusable workflows.
   - `none`: conversation only, no project files or Git. Use when the user only wants the chat or is in a large unrelated directory.
   - `full`: conversation + filtered project files + full offline `.git` history for complete backup or machine migration.
   - File filters: repeat `-I <path>` (`--include`) to add specific files/directories and `-X <path>` (`--exclude`) to omit paths from the selected scope.
4. **Naming, image management & errors**. The only positional argument to `save` selects sessions. Name the image with `-t <name>` or `--tag <name>` (`--ref` is an alias). Use the requested name exactly. For example, “save as shipped” means `-t shipped`. If no name was requested, omit the tag to let Capsule name the image from the project and time, even with `-o <file.capsule>`. If a requested tag already exists in `cap images --json`, confirm before overwriting or omit `-t` / choose a suffixed name to keep the existing image. `export` defaults to `./<name>.capsule`. `import` adds a suffix on collision (`-2`, `-3`, or pass `-f` to overwrite). `cap image ls`, `cap image rm <name>` (alias `cap rm <name>`), and `cap image rename <old> <new> [-f]` manage local images. Use a short literal topic slug for unnamed output files. If `-o` fails because the file already exists, retry with `-f` or a new literal filename (e.g. `my-work-2.capsule`). After saving, return a concise receipt matching `cap save -i` (`ref`, short digest, session count, saved/archive path, and next `cap load ...` command). On any non-zero exit, report the exact error reason from `~/.capsule/bin/cap`—never paraphrase it as “身份校验失败” / auth failure, and never tell the user to blindly retry the same failing command.
5. **Bootstrap or update**: If `~/.capsule/bin/cap` is not installed yet (for example, when this Skill was installed directly from GitHub or a plugin catalog), check whether `cap` is on `PATH`; if neither exists, install Capsule with `npm install -g agent-capsule --no-fund --no-audit` followed by `cap setup --json` (see `INSTALL.md` for `EACCES` or `npmmirror` fallbacks), then run the matching `~/.capsule/bin/cap` command. When Capsule is installed, `cap setup` syncs integrations to the current CLI version. Check for releases with the same launcher used for setup. If a newer version is available, ask the user whether to update. Follow the upgrade recipe below after confirmation. Keep installs and updates in a separate turn from self-capture.

## Quick reference

| Intent | Command |
| --- | --- |
| Save to local library | `~/.capsule/bin/cap save -t <name> --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" --json` |
| Save & export `.capsule` to Desktop | `~/.capsule/bin/cap save -t <name> --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" -o "$HOME/Desktop/<name>.capsule" --json` |
| Save multiple sessions (by indices or recent) | `~/.capsule/bin/cap save 1,3,5 -t <name> --json`, `~/.capsule/bin/cap save -n 3 -t <name> --json`, or `~/.capsule/bin/cap save -rn 3 -t <name> -w used --json` |
| List, rename, or remove local images | `~/.capsule/bin/cap image ls --json`, `~/.capsule/bin/cap image rename <old> <new> --json`, `~/.capsule/bin/cap rm <name> --json` (or `cap image rm <name>`) |
| Manage remotes & sync across machines | `~/.capsule/bin/cap remote add <alias> ssh://<host> --json`, `~/.capsule/bin/cap remote ls --json`, `~/.capsule/bin/cap push <name> <target> --json`, `~/.capsule/bin/cap pull <name> <target> --json` |
| Move this chat to DSH / Pi / Codex | `~/.capsule/bin/cap move --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" --to <dsh\|pi\|codex> --json` |
| List or filter sessions | `~/.capsule/bin/cap sessions --json` (add `--harness <id>`, `--grep <text>`, `-n 30`, or `-a` for all projects) |
| Bring another app's session into Claude Code | `~/.capsule/bin/cap move <SESSION_ID> --workspace "<PROJECT>" --to claude --json` |
| Inspect a `.capsule` archive | `~/.capsule/bin/cap inspect "<file.capsule>" --json` |
| Attach a `.capsule` to this project | `~/.capsule/bin/cap load "<file.capsule>" --attach . --to claude --on-conflict fail --json` |
| Distill & share selected turns | `~/.capsule/bin/cap distill <IMAGE_ID> --turns 1,3-4 --workspace-mode none --public -o "$HOME/Desktop/<name>.capsule" --json` |
| Check for a Capsule update | `~/.capsule/bin/cap update --check --json` |

## Recipes

### Save or export this chat

Save to the local Capsule image library (`cap images`):

```sh
~/.capsule/bin/cap save -t my-work --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" --json
```

Save and export a `.capsule` file to Desktop:

```sh
~/.capsule/bin/cap save -t my-work --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" -o "$HOME/Desktop/my-work.capsule" --json
```

Add `-w git`, `-w used`, `-w skills`, `-w none`, or `-w full` (and `-I <path>` / `-X <path>` to refine files) when appropriate. Return the saved image name (`ref`) or the exported `archive` path.

### Save multiple sessions or sync across machines

Package several sessions from the last list (`1,3,5` or `-n 3`) or the most recent completed sessions (`-rn 3`) with a deduplicated workspace:

```sh
~/.capsule/bin/cap save 1,3,5 -t my-batch --json
~/.capsule/bin/cap save -rn 3 -t my-batch -w used -I notes.md -X drafts --json
```

Restore a multi-session collection with `cap load <name|file.capsule> <harness>` (pass `--pick 1,3` to restore only selected members). Manage global remotes (`config.json`) or push/pull directly by alias, SSH host, or pathless `ssh://<host>` (uses the remote user's default `cap images` store):

```sh
~/.capsule/bin/cap remote add <alias> ssh://<host> --json
~/.capsule/bin/cap remote ls --json
~/.capsule/bin/cap remote rm <alias> --json
~/.capsule/bin/cap push <name> <target> --json
~/.capsule/bin/cap pull <name> <target> --json
```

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

### Update Agent Capsule

Use the same launcher for the check, update, and verification. If the managed launcher is missing, use the verified `cap` on PATH throughout. Run `~/.capsule/bin/cap update --check --json` and report the current version, target version, channel and installation source. Stable installs follow `latest` and prereleases follow `next`. Use `--latest` or `--next` to select the user's requested channel. If the check cannot verify a release, report that result.

If Capsule is behind, ask the user whether to update to the reported version. After confirmation, for a global CLI run `~/.capsule/bin/cap update --yes --expected VERSION && ~/.capsule/bin/cap doctor --json`. Substitute the confirmed target version for `VERSION` and pass the same channel flag used for the check. If the channel changes, confirm the new version first. Update includes setup and syncs enabled integrations automatically. For older global CLIs without `cap update`, use `~/.capsule/bin/cap --version --json` and `npm view agent-capsule@latest version` (or `agent-capsule@next` for prereleases) to find the exact version before asking. For those older CLIs only, install the confirmed exact npm version in the same global prefix and run `~/.capsule/bin/cap setup --json && ~/.capsule/bin/cap doctor --json`.

For a DSH or Pi plugin, follow the installation-specific guidance from `/cap update`. DSH requires the exact `agent-capsule@<version>` to avoid pnpm's 24-hour minimumReleaseAge window. Confirm replacement, review install-script approvals and reload. For a checkout, update its source and rebuild. Report old and new versions, disabled plugins and locked profiles. Leave disabled plugins and Desktop lock files in place. Open a new chat for updated Skills, reopen Desktop or use `/reload` in Pi when required. See `INSTALL.md` for npm prefix and registry fallbacks.

Request from this chat:

$ARGUMENTS
