# Capsule for DeepSeek Harness

Save, move, share, or load coding conversations right from the DeepSeek Harness chat bar—using `/cap` (or `/capsule`) and zero model tokens.

## Enable the plugin

Look up the stable release with `npm view agent-capsule@latest version`. In DSH Desktop or Web, enter `agent-capsule@VERSION` in **Plugins → Add Plugin**, substituting that exact version. When upgrading, confirm replacement, review any install-script approval, then reload. Pinning the version avoids pnpm’s 24-hour release cooldown.

If you installed the standalone CLI (`npm install -g agent-capsule`), you can also configure the plugin or companion skills from a terminal:

```sh
cap setup --dsh-profile desktop   # or --dsh-profile web
dsh plugin --profile tui add agent-capsule@VERSION   # for DSH TUI
```

## Common commands

| Type in chat | What it does |
| --- | --- |
| `/cap sessions` | List recent sessions in this project (`-a` searches all projects). |
| `/cap move 1 --to dsh` | Pull in row #1 from the session list; open the new session in the left sidebar to continue. |
| `/cap load "~/Desktop/reviewer.capsule" --attach .` | Attach a shared `.capsule` file to this project (stops safely on file conflicts). |
| `/cap move --to codex` | Hand this conversation off to a new Codex session (or `--to pi` / `--to claude`) without moving files. |
| `/cap save -t my-work` | Save this conversation to your local image library (add `-o "~/Desktop/my-work.capsule"` or `--workspace-mode skeleton\|none`). |
| `/cap share reviewer` | Run a secret/path audit and export a clean skeleton workflow to `~/Desktop/reviewer.capsule` for teammates. |
| `/cap setup` | Install companion `$cap` / `/cap` skills for Codex, Claude Code, and Antigravity. |
| `/cap update` | Check the installed version and get upgrade instructions for this installation. |
| `/cap help` | Show core commands (`/cap help --all` shows advanced options). |

Wait for the current turn to finish before saving or moving—Capsule waits for DSH to flush its session log to disk, and the operation runs locally with zero model tokens. Untracked environments (`node_modules`, `.venv`) and build caches are skipped automatically; pass `--strict-symlinks` if you want external symlinks to abort capture instead of being skipped.
