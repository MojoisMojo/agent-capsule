# Capsule for DeepSeek Harness

Bring a conversation from another app into your current project, or share the workflow you have developed with a teammate. Capsule registers `/cap` and `/capsule` in DeepSeek Harness. Existing `/go` commands still work.

## Get started

Enable the installed Capsule bundle in the Desktop plugin manager. With the standalone package installed, `cap setup --dsh-desktop` can register it for you. If setup reports a locked profile, quit Desktop, run setup again, then reopen the app. For the TUI, install the archive into the profile you use.

```sh
dsh plugin --profile tui add ./agent-capsule-1.0.0.tgz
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

Finish the current turn before packing. Capsule waits for DSH to flush the session log. Migration itself uses zero model tokens.
