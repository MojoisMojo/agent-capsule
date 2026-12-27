---
name: cap
description: Use Agent Capsule in Pi Roam to list, save, export or move a completed conversation, or open a .capsule archive. 支持用 cap 保存当前对话、导出聊天、迁移会话、接收胶囊。
---

# Capsule for Pi Roam

Use `~/.capsule/bin/cap` on the machine running the Roam server. If this chat works on a different machine, use the owner's Capsule commands on the server. Do not substitute a similarly named local chat.

## Save or hand off

- Only idle main conversations are available. For **this chat**, finish this turn and tell the user to open the command palette, choose **Capsule Sessions**, then **Capsule Save** with the full ID. Never substitute the newest session or guess an ID.
- For an earlier chat, run `~/.capsule/bin/cap sessions pi-roam --json`. Match the instance, project and title. Ask the user to choose if ambiguous. Use the full ID from the result, including the instance and main conversation number.
- Save text only with `~/.capsule/bin/cap save "<ID>" --harness pi-roam -c text -w none -s none --json`. Add `-o "<file>.capsule"` for an archive. Include project files only when requested and the local workspace is verified. Remote or unverified folders support conversation only.
- For a handoff, save first and use the returned reference with `~/.capsule/bin/cap load "<ref>" --to <target> --into "<new-folder>" --json`. Confirm the target if missing. Tool calls, approvals and running tasks do not transfer.

## Receive

Inspect an incoming archive with `~/.capsule/bin/cap inspect "<file>.capsule" --json`. Use `~/.capsule/bin/cap load "<file>.capsule" --to pi-roam --into "<new-folder>" --json` in a fresh destination. Report the actual receipt. A queued session needs the Capsule plugin running on the selected Pi. The user sends the next message.

Keep archives local unless asked to share. Never overwrite files or retry a failed operation without resolving its cause.
