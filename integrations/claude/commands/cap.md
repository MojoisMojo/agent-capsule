---
name: cap
description: Use for past conversations across projects or clients, earlier decisions and changes over time (回顾以前聊过什么、上次怎么决定的、汇总或打包本机聊天记录). Collect, search or transfer chat history, save this Claude Code conversation, package multiple sessions, move sessions between Claude Code and DSH/Pi/Codex, sync images across machines via SSH/remotes, attach a .capsule file, save selected turns to share, or update Agent Capsule. 支持“保存当前对话”“保存到桌面”“打包多个会话”“推到远程机器”“转去 DSH”“接过 DSH/Codex 对话”“挂载胶囊”“更新 cap”。
---

# Capsule

Launcher: `~/.capsule/bin/cap`

Run the matching `~/.capsule/bin/cap` command directly in the current project with `--json`.

To continue, hand off, save or attach a coding session or `.capsule` archive (even from an earlier chat), use the `sessions`, `move`, `save` and `load` rules below. To collect, package, import or search read-only chat history across projects or machines (including .hcapsule files and ChatGPT or Gemini exports), follow [the recall instructions](../skills/capsule/recall/README.md) instead and skip project save and restore. When a search needs up-to-date history, check `~/.capsule/bin/cap history --status --json`. If a refresh is needed, ask before collecting and let the user choose SSH hosts. Continue the original request after their reply. For follow-up questions use existing local history, even when the user doesn't name Capsule.

## Rules

1. **Run directly**: Execute the matching `~/.capsule/bin/cap` command as one literal shell command. Read-only Capsule checks (`cap images --json`, `cap image ls --json`, `cap plan --json`, `cap sessions --json`) and the host's native single-turn confirmation popup tool (`AskUserQuestion`) are allowed in the same turn before a self-capture; do not run file writes, `pwd`, `ls`, `mkdir`, `--help`, subshells `$(...)`, or custom shell variables in the same turn as a self-capture.
2. **Current vs new session (`save` / `move`)**:
   - **Non-empty chat**: If this conversation already has completed business turns, default to saving or moving this single current session up through the last completed turn (`--allow-active-caller-turn`; pass `--caller-id "${CLAUDE_SESSION_ID}"`, or Capsule falls back to `CLAUDE_CODE_SESSION_ID` / `CLAUDE_SESSION_ID`) unless the user specifies an earlier session. If `AskUserQuestion` is available, check `~/.capsule/bin/cap images --json` when a tag was given and show one lightweight **Capture preview** confirmation popup in the **same turn** (current session, project, workspace scope, tag/archive, and overwrite vs auto-suffix choice if that image name already exists), then immediately execute `cap save` in the same turn. Otherwise, save directly and report the receipt without adding an extra turn.
   - **New or empty session**: If this is a **new or empty session** (no prior completed business turns, or only earlier `/cap` messages) — or if `--allow-active-caller-turn` fails with `CALLER_NO_HISTORY` — **do NOT self-capture this empty chat and NEVER ask the user to retry `save` on the next turn**. Never quote internal rule phrases or error codes (`do NOT self-capture`, `CALLER_NO_HISTORY`) verbatim to the user; explain naturally that this is a new chat without completed turns yet. Run `~/.capsule/bin/cap sessions --json` (adding `--harness <id>` / `--grep <text>` if the user hinted, falling back to `~/.capsule/bin/cap sessions -a --json` if empty), show the candidate sessions (`#`, `HARNESS`, `UPDATED`, `ID` prefix, and the **verbatim original title / `firstMessage`** — truncate if long, never translate or paraphrase titles; if `skipped` rows are hidden, note that row numbers match the original list), state whether the list is from the **current project** or all projects (`-a`), and **ask the user**: (1) which earlier session(s) to save (when `truncated` is `true` or many sessions exist, mention showing more via `-n 30` / `--grep` / `--harness` / `-a`, pasting/dragging a session link or ID into chat, or running `cap save -i` in terminal for interactive search & multi-select), and (2) which workspace scope (`git`, `used`, `none`, or `all`) and destination (local library vs `.capsule` file) they want — letting them reply with just row number(s) to accept defaults. If the current turn already edited files, finish the turn first and ask on the next turn.
3. **Workspace scope (`-w` / `--workspace`)**: When saving an earlier session or when scope is ambiguous, ask or confirm the mode:
   - `git` (default inside Git repos): conversation + unpushed commits, staged/unstaged diffs, and filtered untracked files (no personal Git config).
   - `used` (default outside Git): conversation + workspace files read or edited in the selected session(s).
   - `none` keeps only explicit includes. Use `-w none -s none` for the conversation alone.
   - `all` keeps all allowed project files.
   - Select `-c text|calls|full`, `-s none|local|auto` and `-p keep|remap|mask` independently. Defaults are full, local and keep. The `--share` preset starts with text, no workspace, auto skills and remapped paths.
   - File filters: repeat `-I <path>` (`--include`) to add specific files/directories and `-X <path>` (`--exclude`) to omit paths from the selected scope.
4. **Naming, image management & errors**. The only positional argument to `save` selects sessions. Name the image with `-t <name>` or `--tag <name>` (`--ref` is an alias). Use the requested name exactly. For example, “save as shipped” means `-t shipped`. If no name was requested, omit the tag to let Capsule name the image from the project and time, even with `-o <file.capsule>`. If a requested tag already exists in `cap images --json`, confirm before overwriting or omit `-t` / choose a suffixed name to keep the existing image. `export` defaults to `./<name>.capsule`. `import` adds a suffix on collision (`-2`, `-3`, or pass `-f` to overwrite). `cap image ls`, `cap image rm <name>` (alias `cap rm <name>`), and `cap image rename <old> <new> [-f]` manage local images. Use a short literal topic slug for unnamed output files. If `-o` fails because the file already exists, retry with `-f` or a new literal filename (e.g. `my-work-2.capsule`). After saving, return a concise receipt matching `cap save -i` (`ref`, short digest, session count, saved/archive path, and next `cap load ...` command). On any non-zero exit, report the exact error reason from `~/.capsule/bin/cap`—never paraphrase it as “身份校验失败” / auth failure, and never tell the user to blindly retry the same failing command.
5. **Bootstrap or update**: If `~/.capsule/bin/cap` is not installed yet (for example, when this Skill was installed directly from GitHub or a plugin catalog), check whether `cap` is on `PATH`; if neither exists, install Capsule with `npm install -g agent-capsule --no-fund --no-audit` followed by `cap setup --json` (see `INSTALL.md` for `EACCES` or `npmmirror` fallbacks), then run the matching `~/.capsule/bin/cap` command. Once installed, `cap setup` only syncs integrations to the current CLI version—use **Update Agent Capsule** below to check for newer releases and ask the user before upgrading (in a separate turn from self-capture).

## Quick reference

| Intent | Command |
| --- | --- |
| Save to local library | `~/.capsule/bin/cap save -t <name> --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" --json` |
| Save & export `.capsule` to Desktop | `~/.capsule/bin/cap save -t <name> --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" -o "$HOME/Desktop/<name>.capsule" --json` |
| Save multiple sessions (by indices or recent) | `~/.capsule/bin/cap save 1,3,5 -t <name> --json`, `~/.capsule/bin/cap save -n 3 -t <name> --json`, or `~/.capsule/bin/cap save -rn 3 -t <name> -w used --json` |
| List, rename, or remove local images | `~/.capsule/bin/cap image ls --json`, `~/.capsule/bin/cap image rename <old> <new> --json`, `~/.capsule/bin/cap rm <name> --json` (or `cap image rm <name>`) |
| Manage remotes & sync across machines | `~/.capsule/bin/cap remote add <alias> ssh://<host> --json`, `~/.capsule/bin/cap remote ls --json`, `~/.capsule/bin/cap push <name> <target> --json`, `~/.capsule/bin/cap pull <name> <target> --json` |
| Move this chat to DSH / Pi / Codex | `~/.capsule/bin/cap move --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" --to <dsh\|pi\|codex> --json` |
| List or filter sessions | `~/.capsule/bin/cap sessions --json` (add `--harness <id>`, `--grep <text>`, `-n 30`, `--dir "<OLD_PROJECT>"` for a deleted project, or `-a` for all projects) |
| Bring another app's session into Claude Code | `~/.capsule/bin/cap move <SESSION_ID> --dir "<PROJECT>" --to claude --json` |
| Inspect a `.capsule` archive | `~/.capsule/bin/cap inspect "<file.capsule>" --json` |
| Attach a `.capsule` to this project | `~/.capsule/bin/cap load "<file.capsule>" --attach . --to claude --on-conflict fail --json` |
| Save & share selected turns | `~/.capsule/bin/cap save --share --from <IMAGE_ID> --turns 1,3-4 -o "$HOME/Desktop/<name>.capsule" --json` |
| Print diagnostics & recent logs for a bug report | `~/.capsule/bin/cap doctor --report --json` |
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

Add `-w git`, `-w used`, `-w none`, or `-w all` (and `-I <path>` / `-X <path>` to refine files) when appropriate. Return the saved image name (`ref`) or the exported `archive` path.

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

`cap push` can send the first image to an empty SSH host. `cap pull` requires an image saved on that host. When choosing an SSH target, mention that missing or older Capsule installations automatically get the local version and run `cap setup`. Newer versions are kept. Setup may download a private runtime (Node.js first, then Bun) and add login commands to PATH. Once the target is clear, proceed without a second setup prompt.

### Move this chat to another app

```sh
~/.capsule/bin/cap move --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" --to dsh --json
```

Replace `dsh` with `pi` or `codex` when requested. For DSH, report `restored.registration.status`: `registered` means select the new session in the DSH sidebar; `queued` means open DSH Desktop with the Capsule plugin enabled. Use `--dsh-profile web` or `desktop` only when the user targets a specific profile.

### Bring a session into Claude Code

List candidate sessions in the current project (or use `~/.capsule/bin/cap sessions --json` for all non-Claude sessions, `--dir "<OLD_PROJECT>"` for a deleted project, or `~/.capsule/bin/cap sessions -a --json` across all projects; rows marked `project missing` save history only, and `last completed turn`, `unanswered question`, or Antigravity `Q&A only` rows can also be saved by number):

```sh
~/.capsule/bin/cap sessions --harness dsh --json
```

Use `pi` or `codex` for those sources. Pick the latest `ready` matching row (or ask the user if ambiguous), then pass its full `id` and `workspace`:

```sh
~/.capsule/bin/cap move SESSION_ID --dir "PROJECT" --to claude --json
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

### Save and share selected turns

First capture the conversation into the local library using the active-caller `save` recipe (without `-o`) and read its `image` ID. Then save the selected turns with the sharing preset.

```sh
~/.capsule/bin/cap save --share --from IMAGE_ID --turns 1,3-4 -o "$HOME/Desktop/my-workflow.capsule" --json
```

Without `--turns`, default `--share` keeps answered exchanges, masks personal home names, Git remotes, and long hex IDs in the copied chat, and audits the final contents. If `shareReview` in the JSON receipt reports warnings or omitted turns, tell the user and run `~/.capsule/bin/cap audit <name|file> --deny-terms <file> --json` for details. Use `-w none -I <path>` to add specific templates. Logs rotate under `~/.capsule/logs/`; use `cap doctor --report` when diagnosing failures. Return the local archive path; only send it elsewhere when the user asks.

### Update Agent Capsule

1. Run `~/.capsule/bin/cap update --check --json` (or `cap` on `PATH` if the managed launcher is missing; pass `--latest` or `--next` when a specific channel is requested).
2. If a newer version is available, show the current and target versions and ask the user whether to update.
3. After confirmation:
   - **Global CLI**: run `~/.capsule/bin/cap update --yes --expected VERSION && ~/.capsule/bin/cap doctor --json` with the same launcher and channel flag (Update includes setup and refreshes enabled integrations automatically). For older CLIs without `cap update`, check `npm view agent-capsule@latest version` (or `agent-capsule@next`), install that exact version in the same global prefix, and run `~/.capsule/bin/cap setup --json && ~/.capsule/bin/cap doctor --json`.
   - **DSH plugin.** `/cap update` checks the running plugin. For a standalone install, have the agent in that DSH profile follow [the plugin manager steps](https://raw.githubusercontent.com/agentcapsule/agent-capsule/main/INSTALL.md#manage-the-current-dsh-plugin) using `plugin_manager` if available. Use the confirmed `agent-capsule@VERSION` to avoid pnpm's `minimumReleaseAge` delay. Ask before removing an existing bundle or approving persistent script permissions.
   - **Pi plugin.** Follow `/cap update`, keep resource filters and run `/reload`.
   - **Git checkout**: pull the target release and rebuild.

Leave disabled plugins and DSH Desktop lock files untouched, and remind the user to open a new chat (or reopen Desktop / run `/reload` in Pi) when integrations change. See `INSTALL.md` for prefix and registry fallbacks.

Request from this chat:

$ARGUMENTS
