---
name: cap
description: Use Capsule to list Antigravity sessions in this project, export a completed conversation, or hand a selected conversation to another coding app. 支持“把这个项目接过去”和“把会话存到桌面”。
---

# Capsule

Work in the user's project. To identify the conversation, use the installed launcher in the recipe below. Read its JSON result and use the session ID the user selected. If the current conversation is active or has an incomplete transcript, report its status. Never substitute another conversation for “this chat.”

```sh
cap sessions --harness antigravity --json
```

For a completed conversation, replace SESSION_ID with its exact ID. To hand it to a running DeepSeek Harness Desktop in the same project:

```sh
cap eject --harness antigravity --pick SESSION_ID --to dsh --json
```

Use `--to codex`, `--to pi` or `--to claude` for the corresponding receiver when requested. Report the receiving session ID and registration status. For a private archive on the Desktop:

```sh
cap pack --harness antigravity --pick SESSION_ID -o "$HOME/Desktop/my-work.capsule" --json
```

When the user asks about an incoming archive, inspect it locally:

```sh
cap inspect "$HOME/Downloads/team-agent.capsule" --json
```

Antigravity needs a verified native history importer to resume a conversation from a different app. Explain this boundary when the user asks to import into Antigravity. Leave the workspace and native databases intact. A successful archive inspection does not register a chat. Ask before sharing a private archive.
