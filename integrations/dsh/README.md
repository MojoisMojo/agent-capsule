# Capsule for DeepSeek Harness

Bring a conversation from another app into your current project, or share the workflow you have developed with a teammate. Capsule registers `/cap` and `/capsule` in DeepSeek Harness. Existing `/go` commands still work.

## Get started

In **DeepSeek Harness Desktop**, open **Plugins → Add Plugin**, enter `agent-capsule`, and enable Capsule in the **desktop** profile. If you already installed the standalone CLI (`npm install -g agent-capsule`), `cap setup --dsh-desktop` can register it for you—if setup reports a locked profile, quit Desktop, run `cap setup --dsh-desktop` again, then reopen the app. For the TUI, add `agent-capsule` to the profile you launch:

```sh
dsh plugin --profile tui add agent-capsule
```

## Continue or share a session

| In the chat box | What happens |
| --- | --- |
| `/cap recent` | See recent sessions and their titles across local apps. |
| `/cap grab 1` | Import the listed project and conversation. Select the new session in the project sidebar. |
| `/cap grab "~/Desktop/reviewer.capsule"` | Attach an archive to this project. A conflicting file stops the import. |
| `/cap eject --to codex` | Continue the current project in a new native Codex session. |
| `/cap export reviewer` | Audit the selected history and workspace skeleton, then write `~/Desktop/reviewer.capsule`. Review private conversation text before sharing. |
| `/cap setup` | Install the companion chat skills. In Codex, invoke `$cap`. |
| `/cap help` | Show commands for planning, packing, restoring and transferring a session. |

A numbered or local-folder grab binds the new session to the source project on this machine. You can keep editing the same files as soon as the session appears in the sidebar. Portable captures skip untracked environments and build caches. A capture lists any external symlinks it skipped. Add `--strict-symlinks` to stop on the first such link.

Finish the current turn before packing. Capsule waits for DSH to flush the session log. Migration itself uses zero model tokens.
