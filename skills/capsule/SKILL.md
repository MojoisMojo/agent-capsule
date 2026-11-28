---
name: capsule
description: Save this conversation and workspace, continue a session from another AI app, or share selected teaching turns as a Capsule. Use for requests such as “把当前对话发到桌面”, “把这篇论文转去 DSH”, “接过另一个项目的聊天”, or “把审稿经验提炼成分享包”.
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

For “send this to DSH”, replace `pack` with `eject` and replace the output-file option with `--to dsh`. Other receivers are `pi`, `codex` and `claude`. Use the requested destination. A DSH receipt of `registered` means the user can select the session in the sidebar. With `queued`, the receiver will register it when the desktop plugin starts.

## Bring another project here

Run a directory import with its absolute path as one argument. For an archive or a Capsule Hub link, use the file path or URL instead. Set the receiving harness to the current app.

```sh
cap grab "/path/to/paper" --to codex --json
```

If the user asks what is available, run `cap recent --json`. Show the titles and project directories. For a selection, use that row's workspace path and its full session ID with `--pick`. A recent-list number belongs to the list where it was displayed.

## Share the workflow you practiced

First capture the source using the same active-caller recipe with `pack` and `--json`, omitting the output-file option. Use the returned image ID. Select the completed turns that demonstrate the requested habit, correction or review style. Choose `--workspace-mode none` for conversation and skills, or `skeleton` with explicit `--include` paths when the user wants to share particular templates.

```sh
cap distill IMAGE_ID --turns 1,3-4 --workspace-mode none --public -o "$HOME/Desktop/paper-reviewer.capsule" --json
```

Replace the sample ID, turns and filename with the actual selection. Use `--deny-terms FILE` when the user supplies a private vocabulary. The public export checks the selected content before writing the file. If the audit flags material, report the finding and revise the selection before exporting. Return the local archive path; send it to another person only when the user requests delivery.
