# T3 Code logical threads

| Field | Value |
| --- | --- |
| Analyzed Harness Version | T3 server 0.1.17, projection schema 2, t3-thread-v1 |
| Spec Revision | 1.0.0 |
| Last Verified Date | 2026-12-22 |
| Verification Status | Partial / Preview |
| Capsule Adapter Entrypoints | [Reader](../../src/harnesses/t3code/database.ts), [adapter](../../src/harnesses/t3code/adapter.ts), [bridge](../../src/harnesses/t3code/bridge.ts), [archive validator](../../src/harnesses/t3code/format.ts) |

## 1. Discovery

`cap sessions t3code` reads `userdata/statev2.sqlite` under `T3CODE_HOME` (default `~/.t3`). A project filter matches the actual checkout, using the thread's worktree path before its project root. Use `-a` to search across local projects. There is no setup plugin and no T3 receiver.

## 2. Archive records

```jsonl
{"type":"thread","version":1,"id":"thread-a"}
{"type":"message","role":"user","text":"启动控制台。","attachments":[]}
{"type":"message","role":"assistant","text":"示例占位符已保留。","attachments":[]}
```

A logical capture contains a versioned header, visible messages in creation order with message ID as a tie breaker, then selected activity summaries in turn-item order. The context view contains only text. Distribution checks the ordered role and body of each view message against the stream. A mismatched view or unsupported stream version fails admission.

## 3. Consistent reads

Each selected thread is read in a short read-only transaction, including committed WAL changes. The reader checks table and column names, declared types, projection metadata when available, and payload shapes. Run `cap doctor` or `cap sessions t3code` for schema diagnostics. Discovery across all clients skips incompatible T3 profiles. A thread-local digest guards numbered selection and publication. Busy or changed sources require a fresh selection. A runtime without a real read-only SQLite backend cannot capture T3.

## 4. History boundaries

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

## 9. Evidence

The [upstream contracts](https://github.com/pingdotgg/t3code/blob/fd21d9cf44607c0d5630f08239923d2c704409d4/packages/contracts/src/orchestrationV2.ts) and [projection store](https://github.com/pingdotgg/t3code/blob/fd21d9cf44607c0d5630f08239923d2c704409d4/apps/server/src/orchestration-v2/ProjectionStore.ts) define the supported subset. Verification uses synthetic SQLite and native session fixtures, including a compiled CLI run against a subset of upstream table definitions. Live server resume, source migrations and writing back into T3 are outside this scope.
