---
name: capsule
description: Save this conversation and workspace, continue a session from another AI app, or share selected teaching turns as a Capsule. Use when the user names Capsule or asks to move this chat to DSH, bring a DSH or Pi session into Codex, save a .capsule to the Desktop, attach a shared .capsule to this project, or share selected teaching turns. 支持“转去 DSH”“接过之前的对话”“保存到桌面”“把胶囊挂载到当前项目”。 For a named Capsule request, read only this SKILL.md with one direct cat command first. It contains the bound launcher and recipes for the current project.
---

# Capsule

Use the shell tool in the current conversation. Tell the user which project and session the receiver can open, or where to find the exported file.

## Save or switch this conversation

Capture the completed work through the last finished turn. The active-caller option drops the trailing request to run Capsule after checking that it belongs to this session. Run **one direct command** in the current workspace. Keep its executable, caller identity and arguments in that same tool call. If the identity check fails, report the reason and preserve the user's choice of session.

In Codex, the shell inherits `CODEX_THREAD_ID`. With a standalone shell tool, pass the command as its `cmd`. In Desktop JavaScript tool mode, use one invocation shaped like `text(await tools.exec_command({"cmd":"COMMAND"}))` with the actual command encoded as a JSON string. To save a local copy:

```sh
cap pack --harness codex --allow-active-caller-turn -o "$HOME/Desktop/my-work.capsule" --json
```

In Claude Code, the shell can supply the caller identity through `CLAUDE_CODE_SESSION_ID` or `CLAUDE_SESSION_ID`. Use the host’s session ID substitution when available. An empty substitution falls back to the ID inherited by the shell.

```sh
cap pack --harness claude --allow-active-caller-turn --caller-id "${CLAUDE_SESSION_ID}" -o "$HOME/Desktop/my-work.capsule" --json
```

For “move this conversation and workspace to DeepSeek Harness”, run:

```sh
cap eject --harness codex --allow-active-caller-turn --to dsh --json
```

Use the requested receiver. In Claude Code substitute the Claude caller flags shown above. A DSH registration status of `registered` means the user can select the new session in the workspace sidebar. For `queued`, tell the user to open DSH Desktop with the Capsule plugin enabled. Both commands require a completed work turn preceding the capture request. For a personal backup, return the archive path. For a file to share, use the audited workflow below.

## Bring a conversation into Codex

For “bring in the DSH or Pi conversation from this project”, run in the receiving project. If the user names a source app, list its sessions first:

```sh
cap sessions --harness dsh --json
```

Use `pi` for a Pi source. Find the most recently updated **ready** row matching the requested title and project (or ask the user to choose when the request is ambiguous). Pass its actual workspace and full session ID in place of the examples:

```sh
cap grab "/path/to/project" --to codex --pick SESSION_ID --json
```

If the user simply wants the last conversation from another tool for the current project, use:

```sh
cap grab . --to codex --json
```

Read the returned `restored.sessionId`, title and `restored.workspace`. This creates a separate Codex conversation. Tell the user to open the matching project and select the imported conversation; if the current list is stale, reopen the project. Give `codex resume SESSION_ID` from the returned workspace as a direct alternative, replacing the placeholder with the actual UUID. The current chat stays open. When the user asks for other projects on the machine, use `cap recent --json`. Use full IDs for a selection.

## Attach a capsule file to the current project

When the user gives a file, use its actual path, the current project, and the current harness. A path containing spaces is one quoted argument. For Codex:

```sh
cap open "$HOME/Desktop/team-agent.capsule" --attach . --to codex --on-conflict fail --json
```

Return the new session ID and workspace as above. If Capsule reports a conflicting path, name it and let the user choose what to keep before retrying.

## Share the workflow you practiced

First capture the source using the same active-caller recipe with `pack` and `--json`, omitting the output-file option. Use the returned image ID. Select the completed turns that demonstrate the requested habit, correction or review style. Choose `--workspace-mode none` for conversation and skills, or `skeleton` with explicit `--include` paths when the user wants to share particular templates.

```sh
cap distill IMAGE_ID --turns 1,3-4 --workspace-mode none --public -o "$HOME/Desktop/paper-reviewer.capsule" --json
```

Replace the sample ID, turns and filename with the actual selection. Use `--deny-terms FILE` when the user supplies a private vocabulary. The public export checks the selected content before writing the file. If the audit flags material, report the finding and revise the selection before exporting. Return the local archive path; send it to another person only when the user requests delivery.
