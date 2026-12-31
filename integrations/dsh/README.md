# Capsule for DeepSeek Harness

Ask your agent to find a past discussion, transfer a session or share a solution. You can also use the plugin’s shortcuts to work locally without calling a model.

## Enable the plugin

In DSH Desktop or Web, send one prompt to your agent.

**Stable (default)**

```text
Follow this guide to install the stable Agent Capsule plugin in this DSH profile.
https://raw.githubusercontent.com/agentcapsule/agent-capsule/dev/INSTALL.md
```

**Preview**

```text
Follow this guide to install the preview Agent Capsule plugin in this DSH profile.
https://raw.githubusercontent.com/agentcapsule/agent-capsule/dev/INSTALL.md
```

Your agent checks existing installations and asks before upgrading. Follow the client’s approval and restart prompts. The plugin works without a global CLI.

## In Agent

Start a new chat and ask “Use cap to collect chats on this computer.” The reply lists the coding and office clients included and the number of local office accounts. Try “Did we see this timeout in another project? What fixed it?” On a desktop, open the optional link within five minutes to include ChatGPT, Gemini and Doubao web chats.

In DSH Desktop, select a capsule with **+ → File** or drag it into the composer. Ask “Use cap to restore this capsule to a new folder.” In DSH Web, give the file location on the machine running DSH.

## Manual installation

Find the stable version with `npm view agent-capsule@latest version` or the preview with `npm view agent-capsule@next version`. Enter `agent-capsule@<version>` in **Plugins → Add Plugin**. Review any replacement and script prompts and reload as directed. Pinning the version avoids pnpm’s 24-hour cooldown.

If you installed the standalone CLI (`npm install -g agent-capsule`), you can also configure the plugin or companion skills from a terminal:

```sh
cap setup --dsh-profile desktop   # or --dsh-profile web
dsh plugin --profile tui add agent-capsule@VERSION   # for DSH TUI
```

## Shortcut reference

Use these commands to operate the plugin directly. History stays in plain text on the computer running DSH. Only a short receipt goes to the next model turn.

| Shortcut | What it does |
| --- | --- |
| `/cap sessions` | List recent sessions in this project (`-a` searches all projects). |
| `/cap recall` | Choose SSH hosts. Only supported coding clients are scanned remotely. Add `--local` to scan supported local clients, including every local office account. |
| `/cap recall --harness codex,workbuddy` | Collect only these two clients. |
| `/cap recall --harness chatgpt,gemini --web-range year` | Open the browser on a local desktop to collect the past year of web chats. |
| `/cap history "cache"` | Search local history offline. Omit the phrase to browse or use `/cap history --session <id>` to read a result. |
| `/cap move 1 --to dsh` | Pull in row #1 from the session list; open the new session in the left sidebar to continue. |
| `/cap load "~/Desktop/reviewer.capsule" --attach .` | Attach a shared `.capsule` file to this project (stops safely on file conflicts). |
| `/cap move --to codex` | Hand this conversation off to a new Codex session (or `--to pi` / `--to claude`) without moving files. |
| `/cap save -t my-work` | Save this conversation to your local image library (add `-o "~/Desktop/my-work.capsule"`, `-w none\|used\|git\|all`, or `-c`/`-s`/`-p` to control content independently). |
| `/cap save --share -t reviewer -o "~/Desktop/reviewer.capsule"` | Keep answered exchanges, mask home directory names, Git remotes, and long hex IDs in the copy, audit the result, and warn in the receipt. Run `/cap audit "~/Desktop/reviewer.capsule"` for details. |
| `/cap setup` | Install companion `$cap` / `/cap` skills for Codex, Claude Code, and Antigravity. |
| `/cap update` | Check the installed version and get upgrade instructions for this installation. |
| `/cap help` | Show core commands (`/cap help --all` shows advanced options). |

Wait for the current turn to finish before saving or moving—Capsule waits for DSH to flush its session log to disk, and the operation runs locally with zero model tokens. Untracked environments (`node_modules`, `.venv`) and build caches are skipped automatically; pass `--strict-symlinks` if you want external symlinks to abort capture instead of being skipped.
