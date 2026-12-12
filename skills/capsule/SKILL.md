---
name: capsule
description: Save this conversation, move it to another AI app, attach a shared .capsule, or share selected teaching turns. 支持“转去 DSH”“接过之前的对话”“保存到桌面”“把胶囊挂载到当前项目”。 Use the recipe immediately when this Skill is in context. If only the catalog description is visible, read this file once for the bound launcher.
---

# Capsule

**To save or hand off this chat, run the matching command below now in the current project.** 无需额外探路，直接执行对应命令。 The installed recipes contain the launcher path. You can skip `pwd`, `ls`, help, session discovery, and a second Skill read. Report the receiving project and session, or the exported file.

## Save or switch this conversation

Capture through the last finished turn. Capsule checks the active caller and leaves the handoff request out of the snapshot. If this turn also changed project files, finish the work and make the handoff a separate request on the next turn. If the command reports an invalid argument, correct it and retry in the same chat.

In Codex, the shell inherits `CODEX_THREAD_ID`. Use the shell tool the host provides. Desktop code mode can pass the same command as the `cmd` argument to `tools.exec_command`. To save a local copy:

```sh
cap save my-work --harness codex --allow-active-caller-turn -o "$HOME/Desktop/my-work.capsule" --json
```

In Claude Code, the shell can supply the caller identity through `CLAUDE_CODE_SESSION_ID` or `CLAUDE_SESSION_ID`. Use the host’s session ID substitution when available. An empty substitution falls back to the ID inherited by the shell.

```sh
cap save my-work --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" -o "$HOME/Desktop/my-work.capsule" --json
```

For “move this conversation and workspace to DeepSeek Harness”, run:

```sh
cap move --harness codex --allow-active-caller-turn --to dsh --json
```

Use the requested receiver. In Claude Code substitute the Claude caller flags shown above. A DSH registration status of `registered` means the user can select the new session in the workspace sidebar. For `queued`, tell the user to open DSH Desktop with the Capsule plugin enabled. Both commands require a completed work turn preceding the capture request. For a personal backup, return the archive path. For a file to share, use the audited workflow below.

## Bring a conversation into Codex

For “bring in the DSH or Pi conversation from this project”, run in the receiving project. If the user names a source app, list its sessions first:

```sh
cap sessions --harness dsh --json
```

Use `pi` for a Pi source. Find the most recently updated **ready** row matching the requested title and project (or ask the user to choose when the request is ambiguous). Pass its actual workspace and full session ID in place of the examples:

```sh
cap move SESSION_ID --workspace "PROJECT" --to codex --json
```

For the last conversation from another tool in the current project, choose the latest **ready** non-Codex row from this list and use the same move command above.

```sh
cap sessions --json
```

Read the returned `restored.sessionId` and `restored.workspace`. This creates a separate Codex conversation. Tell the user to open the matching project and select the imported conversation; if the current list is stale, reopen the project. Give `codex resume SESSION_ID` from the returned workspace as a direct alternative, replacing the placeholder with the actual UUID. The current chat stays open. When the user asks for other projects on the machine, use `cap sessions -a --json`. Use full IDs for a selection.

## Attach a capsule file to the current project

When the user gives a file, use its actual path, the current project, and the current harness. A path containing spaces is one quoted argument. For Codex:

```sh
cap load "$HOME/Desktop/team-agent.capsule" --attach . --to codex --on-conflict fail --json
```

Return the new session ID and workspace as above. If Capsule reports a conflicting path, name it and let the user choose what to keep before retrying.

## Share the workflow you practiced

First capture the source using the same active-caller recipe with `save` and `--json`, omitting the output-file option. Use the returned image ID. Select the completed turns that demonstrate the requested habit, correction or review style. Choose `--workspace-mode none` for conversation and skills, or `skeleton` with explicit `--include` paths when the user wants to share particular templates.

```sh
cap distill IMAGE_ID --turns 1,3-4 --workspace-mode none --public -o "$HOME/Desktop/paper-reviewer.capsule" --json
```

Replace the sample ID, turns and filename with the actual selection. Use `--deny-terms FILE` when the user supplies a private vocabulary. The public export checks the selected content before writing the file. If the audit flags material, report the finding and revise the selection before exporting. Return the local archive path; send it to another person only when the user requests delivery.
