# Capsule for DeepSeek Harness

Pick up a conversation you started in another tool right inside your current project, or package a workflow you’ve dialed in so teammates can use it too. Once enabled, Capsule adds `/cap` and `/capsule` to the DeepSeek Harness chat bar.

## Enable the plugin

In **DeepSeek Harness Desktop**, open **Plugins → Add Plugin**, enter `agent-capsule`, and enable it in the **desktop** profile. Already installed the CLI (`npm install -g agent-capsule`)? Run `cap setup --dsh-desktop` to wire it up automatically—if Desktop is open and holding the profile lock, quit the app once, rerun `cap setup --dsh-desktop`, and reopen it. For the TUI, add `agent-capsule` to whichever profile you launch:

```sh
dsh plugin --profile tui add agent-capsule
```

## Pick up work or share a workflow

| Type in the chat box | What it does |
| --- | --- |
| `/cap recent` | List recent conversations and project folders across your local tools. |
| `/cap grab 1` | Pull in the top conversation from the list—click the new session in the left sidebar to keep going. |
| `/cap grab "~/Desktop/reviewer.capsule"` | Attach a shared `.capsule` file into your current project, stopping safely if any file conflicts. |
| `/cap eject --to codex` | Hand this project and conversation off to a fresh native Codex session. |
| `/cap export reviewer` | Strip out workspace clutter, check for leaked secrets, and write `~/Desktop/reviewer.capsule`. Skim the kept turns before sending. |
| `/cap setup` | Install companion chat skills so you can invoke `$cap` in Codex (and `/cap` in Claude Code). |
| `/cap help` | Show all commands for planning, packing, restoring, and syncing capsules. |

Grabbing by list number or local folder reuses your existing project directory on disk, so you can keep editing the same files as soon as the session appears in the sidebar. Portable packs automatically skip untracked environments (`node_modules`, `.venv`) and build caches, and list any external symlinks they skipped (pass `--strict-symlinks` if you want external symlinks to abort the pack instead).

Wait for the current turn to finish before packing—Capsule waits for DSH to flush its session log to disk, and the migration itself uses zero model tokens.
