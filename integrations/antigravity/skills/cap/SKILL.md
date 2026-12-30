---
name: cap
description: Use for past conversations across projects or clients, earlier decisions and changes over time (回顾以前聊过什么、上次怎么决定的、按月查会话数和标题、汇总或打包本机聊天记录). Collect, search or transfer chat history, list Antigravity sessions in this project, save or export the current or earlier conversations (single or multiple sessions), move a session to DSH/Codex/Pi/Claude, sync images across machines via SSH/remotes, attach a .capsule file's rules and skills, or update Agent Capsule. 支持“把这个项目接过去”“保存当前对话”“把会话存到桌面”“打包多个会话”“推到远程机器”“挂载胶囊”“更新 cap”。
---

# Capsule

Launcher: `~/.capsule/bin/cap`

Choose the action by the requested result. A date only narrows the session list. Run Capsule yourself and keep the next step in chat. Keep terminal commands, flags and raw receipts out of replies unless the user explicitly asks for commands.

For Antigravity use `BypassSandbox: true` for Capsule and npm from the first call, subject to host approval. The default sandbox can hide entire client directories. Use one literal launcher per call. For desktop recall, obtain permission to run outside the workspace sandbox so the browser receiver survives the command. If access is uncertain, check before treating `ENOENT` or an empty result as no chats. If denied, stop with one sentence in the user's language, e.g. “要继续，请在客户端点「允许」，也可以为 cap 选「始终允许」或把当前会话切到自动执行。”

- “把昨天的对话接到 Codex” → `move`. “把上周的对话存成能续聊的文件” → `save -o`. Use the session recipes below even for older chats. Open an existing image or `.capsule` with `load`.
- “上周怎么决定的” → `history`. Collect or transfer a searchable archive with `recall`.

### History lookup, collection and searchable exports only

To continue, hand off, save or attach a coding session or `.capsule` archive (even from an earlier chat), use the `sessions`, `move`, `save` and `load` rules below. To collect, package, import or search read-only chat history across projects or machines (including monthly chat counts, titles, .hcapsule files and ChatGPT, Gemini or DeepSeek web exports), follow [the recall instructions](recall/README.md) instead and skip project save and restore. When a search needs up-to-date history, check `~/.capsule/bin/cap history --status --json`. For a broad review, let the user choose SSH hosts, harnesses and optional ZIP imports together. A harness selection starts collection without a second confirmation. For local collection run `~/.capsule/bin/cap recall --local --json` directly. It includes coding and office clients. Mention local account counts and append the optional five-minute `browser.url` in the same reply when present, without asking whether to collect web chats. Offer missing `webZipSources` once, including DeepSeek Web via ZIP. Accept a local path or attachment and continue without waiting for optional files. Ask before collecting any undecided sources. Continue the original request after their reply. For follow-up questions use existing local history, even when the user doesn't name Capsule.

## Rules

1. **Run directly.** Use the launcher in the current project with `--json` except for Markdown reports. Run each command as one literal shell command. Before capturing the active chat in the same turn, limit probes to read-only Capsule commands (`cap images --json`, `cap image ls --json`, `cap plan --json`, `cap sessions --json`) and native questions (`ask_question`). Wait for the answer before acting. Avoid writes, `pwd`, `ls`, `mkdir`, `--help`, subshells and custom shell variables. After edits, finish the turn before self-capture.
2. **Keep the requested action and destination.** For a clear single session with no conflict, run `save` or `move` directly. Ask about missing choices, overwrites or wider scope. After a selection, keep `move` and the requested `--to` for handoffs.
   - For this chat, use `--allow-active-caller-turn` through the last completed business turn. The native shell supplies the caller identity.
   - In a new chat with no completed business turns, only Capsule requests, or `CALLER_NO_HISTORY`, skip self-capture. Explain briefly and offer earlier sessions below. Never quote internal rule phrases or ask for a blind retry.
3. **Choose scope.** Follow the requested `-w` mode, or use the default for the selected session's directory.
   - `git` defaults at the Git root only. It records unpushed commits, staged and unstaged changes, and filtered untracked files.
   - `used` defaults in a repository subdirectory or outside Git. It collects files the session read or edited.
   - `all` collects allowed project files, excluding `.git`. `none` keeps only explicit includes. For conversation alone, use `-w none -s none` without includes.
   - Set chat (`-c text|calls|full`), skills (`-s none|local|auto`) and paths (`-p keep|remap|mask`) independently. Ordinary defaults are full, local and keep.
   - Repeat `-I <path>` to include and `-X <path>` to exclude. With `--from`, `-I` can only select files already captured. Include a needed template at first capture too.
4. **Separate library names from output files.** The positional argument selects sessions. Omit `-t` unless the user names the image, even with `-o`. For “save as shipped”, check `~/.capsule/bin/cap images --json` first, then use `-t shipped`. If taken, keep both under a new name or obtain explicit overwrite approval. `import` adds a suffix on collision by default.
   - If `-o` fails, check `saved.name` and `saved.image` in the error receipt. Verify the image against the library. For an existing file, preserve it and use `~/.capsule/bin/cap export <saved.image> -o <new-file.capsule> --json` without recapturing. If the image is uncertain, stop and clarify. Use `-f` only with explicit permission for that exact target.
   - Report the actual error or tell the user what was saved and where. Use the archive path or `ref` and give a next step they can ask for in chat, such as “Open that copy in a new project.”
5. **Bootstrap or update**: If `~/.capsule/bin/cap` is not installed yet (for example, when this Skill was installed directly from GitHub or a plugin catalog), check whether `cap` is on `PATH`; if neither exists, install Capsule with `npm install -g agent-capsule --no-fund --no-audit` followed by `cap setup --json` (see `INSTALL.md` for `EACCES` or `npmmirror` fallbacks), then run the matching `~/.capsule/bin/cap` command. Once installed, `cap setup` only syncs integrations to the current CLI version—use **Update Agent Capsule** below to check for newer releases and ask the user before upgrading (in a separate turn from self-capture).

## Quick reference

| Intent | Command |
| --- | --- |
| Save current chat to local library | `~/.capsule/bin/cap save --harness antigravity --allow-active-caller-turn --json` |
| Save & export current chat to Desktop | `~/.capsule/bin/cap save --harness antigravity --allow-active-caller-turn -o ~/Desktop/notes.capsule --json` |
| Save multiple sessions (by indices or recent) | `~/.capsule/bin/cap save 1,3,5 --json`, `~/.capsule/bin/cap save -n 3 --json`, or `~/.capsule/bin/cap save -rn 3 -w used --json` |
| List, rename, or remove local images | `~/.capsule/bin/cap image ls --json`, `~/.capsule/bin/cap image rename <old> <new> --json`, `~/.capsule/bin/cap rm <name> --json` (or `cap image rm <name>`) |
| Manage remotes & sync across machines | `~/.capsule/bin/cap remote add <alias> ssh://<host> --json`, `~/.capsule/bin/cap remote ls --json`, `~/.capsule/bin/cap push <name> <target> --json`, `~/.capsule/bin/cap pull <name> <target> --json` |
| Move current chat to DSH / Codex / Pi / Claude | `~/.capsule/bin/cap move --harness antigravity --allow-active-caller-turn --to <dsh\|codex\|pi\|claude> --json` |
| List or filter sessions | `~/.capsule/bin/cap sessions --harness antigravity --json` (add `--grep <text>`, `-n 30`, `--dir "<OLD_PROJECT>"` for a deleted project, or `-a` for all projects) |
| Move or export an earlier session | `~/.capsule/bin/cap move <SESSION_ID> --dir "<PROJECT>" --harness antigravity --to <id> --json` |
| Inspect a `.capsule` archive | `~/.capsule/bin/cap inspect "<file.capsule>" --json` |
| Attach rules & skills from a `.capsule` | `~/.capsule/bin/cap load "<file.capsule>" --to antigravity --attach . --on-conflict fail --json` |
| Share selected text only | `~/.capsule/bin/cap save --share -w none -s none --from <IMAGE_ID> --turns 1,3-4 -o ~/Desktop/notes.capsule --json` |
| Check the installation and client integrations | `~/.capsule/bin/cap doctor --json` |
| Prepare a Markdown bug report with recent logs | `~/.capsule/bin/cap doctor --report` |
| Check for a Capsule update | `~/.capsule/bin/cap update --check --json` |

## Recipes

### Save or export the current chat

Save to the local Capsule image library with an automatic name.

```sh
~/.capsule/bin/cap save --harness antigravity --allow-active-caller-turn --json
```

For a Desktop export, replace the example filename with the requested name or a short topic slug.

```sh
~/.capsule/bin/cap save --harness antigravity --allow-active-caller-turn -o ~/Desktop/my-work.capsule --json
```

Add `-w git`, `-w used`, `-w none`, or `-w all` (and `-I <path>` / `-X <path>` to refine files) when appropriate. Return the saved image name (`ref`) or the exported `archive` path.

### Save multiple sessions or sync across machines

A collection requires one workspace. Select rows from the latest list (`1,3,5` or `-n 3`) or the most recent completed sessions (`-rn 3`).

```sh
~/.capsule/bin/cap save 1,3,5 --json
~/.capsule/bin/cap save -rn 3 -w used -I notes.md -X drafts --json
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

### Move the current chat to another app

```sh
~/.capsule/bin/cap move --harness antigravity --allow-active-caller-turn --to dsh --json
```

Use the requested receiver. Read `restored.sessionId` and `restored.workspace` from `move`. For DSH, `restored.registration.status` of `queued` means registration is pending. Open DSH Desktop with the plugin enabled. For `registered`, select the session in the sidebar. Use `--dsh-profile web` or `desktop` only for a requested profile. Never claim the active window switched.

For a completed handoff, guide the user to the project sidebar in Codex or DSH, or the in-chat `/resume` list in Claude Code. If registration is pending, report the pending step. Keep resume commands internal.

### Select an earlier session

`~/.capsule/bin/cap sessions --json` includes the current client and searches the current project and linked worktrees. Filter by source client, `--grep <text>` or `--dir "<OLD_PROJECT>"`. For a cross-project search use `~/.capsule/bin/cap sessions -a --json`. If the user asked only about this project and it is empty, offer to check other projects.

```sh
~/.capsule/bin/cap sessions --harness antigravity --json
```

If ambiguous, show scope, original row numbers, client, update time, ID prefix and verbatim original title or `firstMessage` (truncate if needed). Ask which to use. For truncated results, fetch more with `-n 30` or narrow by topic. Show the next matches in chat. Use numbers from the latest list. `load 1` looks up an image named `1`.

- Check `workspaceMissing` even on a `ready` row. If true, run `~/.capsule/bin/cap save <row> --json` and report that only history was recovered. For a handoff, run `~/.capsule/bin/cap load <new-ref> --here --to dsh --json` in a valid destination project. Never pass the missing directory to `move`.
- For an archive use `save <row> -o <file.capsule>`. Explain any last-completed-turn, unanswered question or Q&A-only limits.
- For a ready handoff in the original project use the full `id` and existing `workspace`. Replace the destination with the requested client.

```sh
~/.capsule/bin/cap move SESSION_ID --dir "PROJECT" --harness antigravity --to dsh --json
```

For an earlier Antigravity export, use `save <row> -o <file.capsule>`.

### Inspect or attach a `.capsule` file

Inspect the archive before choosing how to load it.

```sh
~/.capsule/bin/cap inspect ~/Desktop/team-agent.capsule --json
```

Attach a trusted `.capsule` to the current project:

```sh
~/.capsule/bin/cap load ~/Desktop/team-agent.capsule --to antigravity --attach . --on-conflict fail --json
```

Antigravity `--attach .` writes rules, skills and a short conversation excerpt (`contextRule`). It does not create a native session. Open a new chat in the project to read the rule. For conflicts, show the path and ask before `--on-conflict backup`. If the project must remain untouched, skip attachment. Offer a conversation-only copy for a supported receiver such as Codex using the steps below.

### Continue without changing project files

`--here` can apply Git changes. For full Git recovery check `gitState`, use a clean checkout on the saved branch at its base or HEAD, or use `--into <new-dir>` with the required base available.

For conversation alone from a single image, work in the chosen destination project. Import a file only if keeping the source in the local library is acceptable. Skip import for an existing local image. Use its `ref` as `SOURCE_REF` and the derived `ref` as `CHAT_REF`. Run one step at a time.

```sh
~/.capsule/bin/cap import ~/Desktop/team-agent.capsule --json
~/.capsule/bin/cap save --from SOURCE_REF -w none -s none --json
~/.capsule/bin/cap inspect CHAT_REF --json
```

Proceed only with `workspaceMode` set to `none`, zero `workspaceFiles`, no Git state or resources and no skills. This private copy may still contain tool history.

```sh
~/.capsule/bin/cap load CHAT_REF --here --to codex --json
```

### Save and share selected turns

`--share` defaults to text, no workspace, automatic skills and remapped paths. For text alone, exclude skills explicitly and omit `-I`. Use an existing image ID or first save the selected conversation locally with `-w none -s none`. Replace the example turn numbers with the requested selection.

```sh
~/.capsule/bin/cap save --share -w none -s none --from IMAGE_ID --turns 1,3-4 -o ~/Desktop/my-workflow.capsule --json
```

Omit `--turns` for answered exchanges. Use `--turns 1` for a sole unanswered opening question only when explicitly requested. Report `shareReview.omittedTurns` separately from `shareReview.warnings`. Explain any warnings and check `~/.capsule/bin/cap audit <name|file> --json`. Add `--deny-terms <file>` only for a custom list. Review pasted code and personal details even after automatic masking. Return the local archive path. Send only when asked.

### Update Agent Capsule

1. Run `~/.capsule/bin/cap update --check --json` (use `cap` on PATH if the managed launcher is missing). Keep the installed channel unless the user requests stable (`--latest`) or preview (`--next`). Apply that flag only to the update check and the update itself.
2. For an upgrade or requested channel switch, show both versions and ask the user whether to update. To return to an older stable release, follow the [channel switch steps](https://raw.githubusercontent.com/agentcapsule/agent-capsule/dev/INSTALL.md#updating-capsule) even if `updateAvailable` is false.
3. After confirmation, use the original installation source.
   - **Global CLI upgrade** — run `~/.capsule/bin/cap update --yes --expected VERSION`, then separately `~/.capsule/bin/cap doctor --json` with the same launcher. Update includes setup. For older CLIs without `cap update`, check `npm view agent-capsule@latest version` (or `agent-capsule@next` for preview), install the confirmed version in the original prefix and run `~/.capsule/bin/cap setup --json`, then separately `~/.capsule/bin/cap doctor --json`.
   - **DSH plugin.** `/cap update` checks the running plugin. For a standalone install, have the agent in that DSH profile follow [the plugin manager steps](https://raw.githubusercontent.com/agentcapsule/agent-capsule/dev/INSTALL.md#manage-the-current-dsh-plugin) using `plugin_manager` if available. Use the confirmed `agent-capsule@VERSION` to avoid pnpm's `minimumReleaseAge` delay. Ask before removing an existing bundle or approving persistent script permissions.
   - **Pi plugin.** Follow `/cap update`, keep resource filters and run `/reload`.
   - **Git checkout**: pull the target release and rebuild.

Leave disabled plugins and DSH Desktop lock files untouched, and remind the user to open a new chat (or reopen Desktop / run `/reload` in Pi) when integrations change. See `INSTALL.md` for prefix and registry fallbacks.
