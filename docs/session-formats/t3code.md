# T3 Code logical threads and native session import

| Field | Value |
| --- | --- |
| Analyzed Harness Version | T3 server 0.1.17, projection schema 2, t3-thread-v1 |
| Spec Revision | 1.1.0 |
| Last Verified Date | 2026-12-22 |
| Verification Status | Partial / Preview |
| Capsule Adapter Entrypoints | [Reader](../../src/harnesses/t3code/database.ts), [adapter](../../src/harnesses/t3code/adapter.ts), [bridge](../../src/harnesses/t3code/bridge.ts), [archive validator](../../src/harnesses/t3code/format.ts), [receiver](../../src/harnesses/t3code/receiver.ts), [import checks](../../src/harnesses/t3code/claim.ts), [RPC](../../src/harnesses/t3code/rpc.ts) |

## 1. Discovery

`cap sessions t3code` reads `userdata/statev2.sqlite` under `T3CODE_HOME` (default `~/.t3`). A project filter matches the actual checkout, using the thread's worktree path before its project root. Use `-a` to search across local projects.

`cap setup --t3code` installs the [T3 Code Skill](../../skills/t3code/SKILL.md) under `skills/cap-t3code/SKILL.md` in both provider profiles. T3 Code uses Codex's Skill list and Claude Code's Skill directory. For custom profiles, set `CODEX_HOME` and `CLAUDE_CONFIG_DIR` to the directories T3 uses before setup and doctor. The installer leaves the providers' existing `cap` shortcuts intact.

With provider Skills enabled, select `cap-t3code` in a new chat and ask to list completed T3 threads. To capture the current thread, wait for it to become idle and run the commands below in a terminal. Doctor checks the installed files via `integrations.t3codeSkill`. The T3 database compatibility result is separate.

## 2. Archive records

```jsonl
{"type":"thread","version":1,"id":"thread-a"}
{"type":"message","role":"user","text":"启动控制台。","attachments":[]}
{"type":"message","role":"assistant","text":"示例占位符已保留。","attachments":[]}
```

A logical capture contains a versioned header, visible messages in creation order with message ID as a tie breaker, then selected activity summaries in turn-item order. The context view contains only text. Distribution checks the ordered role and body of each view message against the stream. A mismatched view or unsupported stream version fails admission.

## 3. Consistent reads

Each selected thread is read in a short read-only transaction, including committed WAL changes. A live WAL requires its shared memory file. For a closed database without a WAL or rollback journal, Capsule uses an immutable connection and checks for changes before returning. The reader checks table and column names, declared types, projection metadata when available, and payload shapes. Run `cap doctor` or `cap sessions t3code` for schema diagnostics. Discovery across all clients skips incompatible T3 profiles. A thread-local digest guards numbered selection and publication. Busy or changed sources require a fresh selection. A runtime without a real read-only SQLite backend cannot capture T3.

## 4. History boundaries

Use `cap sessions t3code` to select a thread for handoff. Automatic `cap recall` collection skips the T3 database. A matching native Claude or Codex log can still appear under its original client.

Deleted projects and threads, unfinished runs, active provider turns, pending requests, streaming messages and background work are excluded. Rolled-back runs, notifications and system rows are omitted. Inherited fork history requires a future reader and is skipped. A logical projection is bounded to 100,000 rows and 32 MiB of payload per thread.

## 5. Native bridge

For a verified single-provider history, Capsule can save the original Claude or Codex session with its own native adapter. Strong native identity, instance, workspace and ordered conversation must match. Other supported histories use T3 text projection. A T3 thread ID and a provider session ID have distinct meanings. In a combined listing the verified T3 entry replaces the duplicate native log. Both IDs select it. Filter by `--harness claude` or `--harness codex` to browse the native profile directly.

A verified bridge defaults to the native adapter's full capture. A handoff, imported history, attachments, a weak identity or an incomplete match keeps the logical T3 history. Profile lookup consults the instance in `userdata/settings.json`. Unresolved custom instances cannot fall back to an unrelated default profile.

## 6. Activity and attachments

Tool roster: none

Activity records carry kind, status and order. No tool execution or hidden reasoning is replayed. The source reads only referenced regular files in the profile's attachments directory. Missing or unsafe media is reported. Limits are 50 MiB per file and 128 MiB per capture. Attached files are separate artifacts, with labels in the text. Logical `--share` and `--turns` exports omit attachment files and activity records. Attachment names can remain in the text. Review the result before sharing.

## 7. Workspace scope

Single-checkout threads use normal save options. A T3 task folder can span independent repositories and is saved as conversation only, with no project files or skills. Use the individual checkouts to transfer repository state separately.

## 8. Transfer

```sh
cap sessions t3code
cap save 1 -c text -t demo
cap export demo -o demo.capsule
cap load demo.capsule --to codex
```

Logical threads default to `-c text`. Explicit `-c calls` and `-c full` require a verified native bridge. For `-w git`, restore into a clean checkout with the required base commit. Use `-w all` for an offline workspace snapshot. Claude, Codex, Pi and DSH can receive the projected history. A new client session starts only when the user continues. The archive does not contain the T3 database or its provider credentials.

### Receive in T3 Code

Run from the target checkout. These examples show alternative ways to receive history.

```sh
cap load demo.capsule --to t3code --here
cap move --image demo --to t3code --t3-provider claude --into project-y
```

Capsule publishes a new resumable native session using its existing receiver. Claude sources default to Claude Code. All other sources, including logical T3 threads, default to Codex. Override with `--t3-provider claude` or `--t3-provider codex`. Use the same `CLAUDE_CONFIG_DIR` or `CODEX_HOME` that T3 scans. The project is the session's working directory. A registered linked Git checkout under `T3CODE_HOME/worktrees` can be used directly. T3 may group it under its main checkout when importing.

**Offline or without RPC access**, open the receiving project in T3 Code, review the local provider sessions offered for import, import the desired history and select the conversation. Check the scope first because a project import can include other sessions. The CLI also reports the native resume command. `--isolated-state` prepares an isolated transcript and never contacts T3.

### Authorize a project import

The local receiver discovers `userdata/server-runtime.json` under `T3CODE_HOME`. An explicit `CAPSULE_T3_URL` can supply a loopback HTTP origin with a port. Only local connections are supported. Supply an authorized session through `CAPSULE_T3_TOKEN` for a ticket exchange, or `CAPSULE_T3_WS_TICKET` for a single connection. Keep credentials in the receiving environment. Capsule does not extract T3 secrets, forward authorization over SSH or store credentials in receipts. Authentication requiring additional proof, such as a DPoP-bound session, falls back to manual import.

The receiver requests a ticket with `POST /api/auth/websocket-ticket/rpc` when needed, connects to `/ws` with `orchestrationProtocol=2` and `wsTicket`, then calls `agentSessions.scan`. Read access permits a scan. Import additionally requires operate access and explicit project authorization. Check the project ID and root in the receipt. To authorize the **entire project**, repeat the same local single-image command with the reported ID.

```sh
cap load demo.capsule --to t3code --here --t3-import-project PROJECT_ID
```

Capsule refuses automatic import if the scan is truncated, the registered project or root is ambiguous, the provider differs, the project contains more than one session, or the last active time differs from the native transcript's modification time. An existing project flag (`alreadyImported`) does not establish session ownership. The scan provides aggregate counts and no session ID. A concurrent project change remains possible. Use a dedicated project when scope matters. Review collections manually.

Capsule sends only `projectId` and `expectedWorkspaceRoot` to `agentSessions.import`. T3 owns the event log, provider bindings and projections. Capsule never writes `statev2.sqlite`, submits a prompt or creates a T3 thread by editing a projection.

### Receipt and retry behavior

The JSON result and `recovery.json` keep `requestedHarness: "t3code"` alongside the actual native `harness`, `sessionId` and `workspace`. Read `t3code.provider`, `reason` and `instructions` with the status.

| `t3code.status` | Meaning and next step |
| --- | --- |
| `manual` | The native session is ready. Review the reason and import in T3, or retry with the required authorization. |
| `project-imported` | T3 reported one project import and zero skips. Verify the conversation in T3 before continuing. The server returns no per-session acknowledgment. |
| `unconfirmed` | The request may have reached T3. Check the project before any manual import. Capsule will not resubmit automatically, including after a disconnect or zero imports. |
| `isolated` | Only isolated state was created. Use the native resume command or load into a live profile. |

Capsule stores private delivery receipts and locks under `CAPSULE_HOME/t3code-receipts`. Repeating a delivery to the same checkout, T3 profile and native profile reuses the original native session for that image or live history generation. A changed project identity, edited transcript or interrupted publication requires review. The receiver records uncertainty before submitting an import. When available, `importedCount` and `skippedCount` are project totals.

## 9. Evidence

The [upstream contracts](https://github.com/pingdotgg/t3code/blob/fd21d9cf44607c0d5630f08239923d2c704409d4/packages/contracts/src/orchestrationV2.ts) and [projection store](https://github.com/pingdotgg/t3code/blob/fd21d9cf44607c0d5630f08239923d2c704409d4/apps/server/src/orchestration-v2/ProjectionStore.ts) define the supported subset. The [session contracts](https://github.com/pingdotgg/t3code/blob/fd21d9cf44607c0d5630f08239923d2c704409d4/packages/contracts/src/agentSessions.ts), [scanner](https://github.com/pingdotgg/t3code/blob/fd21d9cf44607c0d5630f08239923d2c704409d4/apps/server/src/project/AgentSessionScanner.ts) and [importer](https://github.com/pingdotgg/t3code/blob/fd21d9cf44607c0d5630f08239923d2c704409d4/apps/server/src/project/AgentSessionImporter.ts) define project scope. Verification used synthetic SQLite WAL and provider logs, a local mock WebSocket server, and both the Bun and compiled Node CLI. An isolated T3 Code 0.1.17 server also imported synthetic histories through both Codex and Claude Code. Each was continued using the T3 CLI and a local test model endpoint, then captured again. Graphical UI interactions and server upgrades remain unverified.
