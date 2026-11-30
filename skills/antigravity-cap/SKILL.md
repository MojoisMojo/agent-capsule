---
name: cap
description: Use Capsule to list Antigravity sessions in this project, export the current or a completed conversation, or hand a selected conversation to another coding app. 支持“把这个项目接过去”和“把会话存到桌面”。
---

# Capsule

For “move this chat,” run this from the current project using the installed launcher. This captures the last completed business turn. The native shell supplies the caller identity.

```sh
cap eject --harness antigravity --to dsh --allow-active-caller-turn --json
```

For “save this chat to my Desktop,” run:

```sh
cap pack --harness antigravity --allow-active-caller-turn -o "$HOME/Desktop/my-work.capsule" --json
```

Read the command's JSON reply. If the current turn edited the project, or there is no earlier completed turn, finish this turn before capturing. For an explicitly requested earlier chat, list the candidates:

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
