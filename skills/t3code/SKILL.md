---
name: cap-t3code
description: Use Agent Capsule for T3 Code threads. Find, save, export or move an idle T3 conversation, or receive a .capsule in T3 Code. 用 cap 保存 T3 Code 对话、导出聊天、迁移线程或接收胶囊。
---

# Capsule for T3 Code

Run `~/.capsule/bin/cap` from the selected checkout on the machine hosting T3 Code. Use the T3 profile the user selected. Never read credentials or edit T3's database.

## Save or hand off

- T3 exposes completed, idle threads. If asked for **this T3 thread** while it is running, finish the turn and give the user the list and save commands below to run in a terminal once idle. Do not fall back to the latest conversation. A provider session ID and a T3 thread ID are distinct.
- For an earlier thread, run `~/.capsule/bin/cap sessions t3code --json`. Match the project and title, and ask the user to choose if ambiguous. Use the full T3 ID from the listing.
- Save the conversation with `~/.capsule/bin/cap save "<ID>" --harness t3code -w none -s none --json`. Add `-o "<file>.capsule"` to export. Include workspace files only if requested. Task folders support conversation only. A verified native log can retain tools. Otherwise expect a text projection.
- To continue elsewhere, use the saved reference with `~/.capsule/bin/cap load "<ref>" --to <target> --into "<new-folder>" --json`. Ask for the destination if unclear.

## Receive

Inspect incoming archives with `~/.capsule/bin/cap inspect "<file>.capsule" --json`. Run `~/.capsule/bin/cap load "<file>.capsule" --to t3code --into "<new-folder>" --json`. Add `--t3-provider codex` or `--t3-provider claude` if requested. Report the provider and the T3 receipt's status and instructions.

A prepared native session does not confirm T3 import. Use `--t3-import-project` only after a matching scan and explicit authorization for the entire project. Do not retry an unconfirmed import automatically. Keep archives local unless asked to share.
