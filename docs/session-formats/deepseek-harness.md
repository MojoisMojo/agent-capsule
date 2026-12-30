# DeepSeek Harness session v4

| Version and provenance | Value |
| --- | --- |
| Spec Revision | 1.2.0 |
| Last Verified Date | 2026-12-21 |
| Analyzed Harness Version | `0.2.2-rc.3` · `39163dd30f703a79079e2d2446545cff3c453738` · Desktop and CLI/TUI · JSONL v4, Zstandard frames · Web and CLI `0.3.0-rc.4` (latest audit) |
| Verification Status | Production Verified |
| Capsule Adapter Entrypoints | [Discovery](../../src/harnesses/native-discovery.ts) · [Decoder](../../src/worker.ts) · [Projector](../../src/harnesses/dsh/project.ts) · [Dialects](../../src/tool-dialects.ts) · [Desktop registration](../../src/dsh-inbox.ts) |

## 1. Storage layout and workspace indexing

Desktop uses `${DSH_HOME:-~/.dsh}/sessions/<project-key>/session-<uuid>/session.v4.jsonl.zstd` on macOS and Linux. The standalone restore also supports `session.v4.jsonl`. For the project key, collapse runs of slash, backslash and colon to a hyphen, preserve ASCII letters, digits, dots, underscores and hyphens, and escape other UTF-16 code units as `~` and four uppercase hex digits. Drop leading hyphens, substitute `root` for an empty key, take 251 characters and surround with `--`. Discovery checks recorded `cwd` against the worktree roots. The path encodings of DSH, Pi and Claude differ. [Key implementation](../../src/harnesses/layout.ts)

Compressed captures require complete RFC 8878 frames, including the length of any skippable frame. A complete first frame does not establish a complete file. An idle pool can contain a `session.lock` file. The Desktop plugin watches the import queue and registers the host-owned workspace and session through the running registry. A disk receipt distinguishes queued from registered. Writing a log alone cannot update a running sidebar. [Frame validation](../../src/zstd-frames.ts) · [Pool test](../../test/desktop-pool.test.ts)

The Desktop inventory includes `storages/workspace.json` and `storages/session_projcache/sessions/<session-id>.json`. Both are host-owned. Capsule stages a session log and `request.json` and atomically renames the job under `capsule-imports/pending/` in the DSH home. The plugin publishes its result under `capsule-imports/receipts/`. A transient profile PID lock and long-lived queue listener have different lifetimes. A failed job is retained for diagnosis. [Profile lock](../../src/harnesses/dsh/profile-lock.ts)

DSH 0.3.0-rc.4 defaults to `session-persistence-jsonl` with `dshHomePath('sessions')`. The optional `session-persistence-sqlite` provider imports a JSONL session on first open and retains its original file. The plugin uses the native agent factory, session store, persisted session-data services and projection APIs. The [native smoke test](../../test/dsh-agent-smoke.mjs) exercises JSONL capture and continuation. [Offline SQLite tests](../../test/dsh-sqlite.test.ts) cover selection, export and restore after migration. Web setup targets the Web profile. Desktop uses its bundled launcher and profile lock.

The offline CLI discovers JSONL v4 and rc.4 SQLite sessions under the same sessions root. Run `cap sessions --harness dsh`, then `cap save <number-or-id>`. A SQLite database contains many conversations, so selecting the database path alone cannot identify a chat. The reader requires read-only SQLite and Zstandard support, verified with Node 24.22.3.

For SQLite schema version 3 the [reader](../../src/harnesses/dsh/sqlite.ts) checks the application ID, opens a read transaction and reads one session in sequence order. The provider's `session_events` view resolves shared fork prefixes. The v4 reader preserves rc.4 `side` and `rewind` origins in the native header while validating common fields through the older pinned decoder. JSON text, Zstandard event payloads and checksummed cold archives feed the existing v4 reader. The CLI verifies the selected session's header, append-only segment identity, event count and archive metadata again before publishing. It uses the same turn rules as JSONL and refuses unreadable histories. If the selected SQLite session changes after listing, run `cap sessions` again to refresh its number. Writes to other conversations in the same database do not invalidate the selection. No DSH profile code runs during discovery.

After migration, DSH retains the previous JSONL. Capsule excludes the retained copy even if the database commit precedes the routing record. A published routing record must match both the ID and database path. An explicit path, a cached save or an old list number cannot silently select it. Other JSONL sessions stay eligible when their routing can be verified. [Storage checks](../../src/harnesses/dsh/storage.ts) · [Migration tests](../../test/session-discovery.test.ts)

## 2. Envelope and event stream

A header identifies the log. Subsequent rows carry a monotonic `seq`, `time`, event `type` and `data`. A row with `surfaceOp` contributes to the current conversational surface. Trace-only rows participate in lifecycle validation. A minimal prefix from a synthesized import follows.

```jsonl
{"type":"session","version":4,"id":"session-00000000-0000-4000-8000-000000000001","createdAt":0,"cwd":"/work/demo","isSeeded":false,"delegationDepth":0}
{"type":"turn/start","seq":0,"time":0,"data":{"turn":1}}
{"type":"step/start","seq":1,"time":0,"data":{"turn":1,"step":1}}
```

Resolve the released format with `releasedV4SessionFormatCodec`, then apply `SurfaceManager`. A replacement addresses `startSeq` and `endSeq` on the existing surface. Concatenating every appended message would resurrect text removed by compaction.

## 3. Turn lifecycle and serialization

For an open follow-up, trim the private snapshot at the last matched `turn/end` with reason `completed`. For a first pending turn or an aborted, interrupted or failed turn, retain only a confirmed `user/message` with source kind `user` after that prefix. Record its turn as interrupted. A mismatched end or torn compressed frame blocks discovery.

An imported turn encloses numbered steps. `assistant/message` can declare several calls. Each `tool/call` and `tool/result` must refer to the same pending ID. End the step when the pending set drains, then end the turn. A new user message cannot interrupt a pending call. Native admission and DeepSeek request encoding check different invariants.

The pinned encoder queues changes to the historical system prompt. At `flushSystemUpdates`, the last emitted wire role must be `user` (also used for tool results). A foreign prompt revision between two assistant messages violates this condition when the next assistant flushes updates. Capsule reserves the head system slot for DSH and archives subsequent foreign revisions. The receiving model/provider comes from the receiving environment. [Encoder at line 87](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm-deepseek/src/serialize.ts#L87) · [Admission](../../src/harnesses/dsh/admission.ts)

## 4. Ambient context and human input

`user/message` can contain host material. Teaching exports distinguish `source.kind === 'user'` from other contributors after replaying the surface edits. A digest matching both authors is ambiguous. Foreign Desktop packets use the shared [ambient catalog](README.md#ambient-catalog). Pure UI rows disappear from projected chat, while native events remain available. Display titles derive from human text. [Authored projection](../../src/harnesses/dsh/authored-view.ts)

## 5. Tool calls and results

Tool roster: `apply_patch`, `ask_user_question`, `bash`, `cordis_inspect_list`, `cordis_inspect_query`, `create_goal`, `create_worktree`, `edit`, `exit_plan_mode`, `get_goal`, `glob`, `grep`, `interrupt_agent`, `job_kill`, `job_list`, `job_output`, `list_agents`, `list_mcp_resource_templates`, `list_mcp_resources`, `list_subagent_models`, `load_workspace_dependencies`, `lsp`, `office_convert`, `office_recalculate`, `office_render`, `plugin_manager`, `plugin_market`, `present`, `propose_action`, `pwsh`, `ralph`, `read`, `read_image`, `read_mcp_resource`, `run_code`, `schedule_create`, `schedule_edit`, `schedule_list`, `schedule_view`, `send_message`, `session_event_read`, `session_event_search`, `session_event_trace`, `session_search`, `session_trace`, `skill`, `stagehand_act`, `stagehand_extract`, `stagehand_navigate`, `stagehand_observe`, `stagehand_screenshot`, `stagehand_tabs`, `str_replace_editor`, `subagent`, `subagent_fork`, `subagent_oar`, `team_task_create`, `team_task_get`, `team_task_list`, `team_task_update`, `terminal_close`, `terminal_list`, `terminal_open`, `terminal_read`, `terminal_send`, `terminal_signal`, `todo_write`, `update_goal`, `user_terminal_list`, `user_terminal_read`, `wait_agent`, `web_fetch`, `web_search`, `workflow`, `working_directory`, `write`.

The [pinned runtime signatures](../../src/tool-dialects-catalog.ts) identify required fields, nested variants and defining modules. `read({file_path,offset?,limit?})` can return numbered lines inside a content envelope. `edit` matches `old_string` and substitutes `new_string`. `bash` accepts `command` and optional `workdir`. Ordinary non-zero subprocess exit may carry `isError:false` and an exit-code footer. `todo_write` snapshots use `{todos:[{content,status}]}`. Preserve the active snapshot across handoff. Arguments in the assistant `tool-call` block and the `tool/call` row are JSON **strings**. `tool/result.data.message` supplies `toolCallId`, content and `isError`. These events feed the trace UI. A restored assistant bubble contains the assistant's own prose. For registry-dependent plugins, consult the captured header and [translation tables](../BUILTIN-TOOL-DIALECTS.md).

<details>
<summary>Pinned DSH tool arguments, including alternate registrations</summary>

A question mark marks an optional field. A repeated name identifies different plugin registrations or argument variants. Use the captured tool declaration to resolve a particular historical call. The source catalog also includes nested object keys and array item constraints.

| Registered name | Input fields |
| --- | --- |
| `plugin_manager` | `action: string, target?: string, enabled?: boolean, runtimeVersion?: string, acceptRisk?: boolean, approvedBuilds?: array, registry?: string, offset?: number, limit?: number` |
| `plugin_market` | `action: string, target?: string, name?: string, query?: string, offset?: number, limit?: number` |
| `list_mcp_resource_templates` | `server: string, cursor?: string` |
| `list_mcp_resources` | `server: string, cursor?: string` |
| `read_mcp_resource` | `server: string, uri: string` |
| `stagehand_act` | `pageId?: string, instruction: string` |
| `stagehand_extract` | `pageId?: string, instruction: string, schema?: object` |
| `stagehand_navigate` | `pageId?: string, url: string` |
| `stagehand_observe` | `pageId?: string, instruction: string` |
| `stagehand_screenshot` | `pageId?: string, fullPage: boolean` |
| `stagehand_tabs` | `action: string` |
| `stagehand_tabs` | `action: string, url?: string` |
| `stagehand_tabs` | `action: string, pageId: string` |
| `propose_action` | `action: string, title: string, brief: string, details: object` |
| `ask_user_question` | `questions: array` |
| `run_code` | `code: string, description: string, timeoutMs?: number, sandbox_permissions?: string, justification?: string` |
| `exit_plan_mode` | `plan: string` |
| `bash` | `description: string, command: string, timeoutMs?: number, workdir?: string, run_in_background?: boolean` |
| `office_convert` | `input: string, format: string, sheet?: string` |
| `office_recalculate` | `input: string, format: string` |
| `office_render` | `input: string, pages?: array, sheet?: string, range?: string, dpi?: integer` |
| `present` | `files: array` |
| `pwsh` | `description: string, command: string, timeoutMs?: number, workdir?: string, run_in_background?: boolean` |
| `cordis_inspect_list` | No arguments |
| `cordis_inspect_query` | `platform: string, provider: string, method: string, input?: *` |
| `bash` | `command: string` |
| `pwsh` | `command: string` |
| `str_replace_editor` | `command: string, path: string, file_text?: null|string, insert_line?: integer|null, new_str?: null|string, old_str?: null|string, view_range?: array|null` |
| `apply_patch` | `input: string` |
| `edit` | `file_path: string, old_string: string, new_string: string, replace_all?: boolean` |
| `read` | `file_path: string, offset?: number, limit?: number` |
| `read_image` | `file_path: string` |
| `write` | `file_path: string, content: string` |
| `glob` | `pattern: string, path?: string` |
| `grep` | `pattern: string, path?: string, include?: string` |
| `terminal_close` | `sessionId: string` |
| `terminal_list` | No arguments |
| `terminal_open` | `type: string, name?: string, cwd?: string` |
| `terminal_read` | `sessionId: string, offset?: number, count?: number` |
| `terminal_send` | `sessionId: string, text: string, submit?: boolean, run_in_background?: boolean` |
| `terminal_signal` | `sessionId: string, signal: string` |
| `user_terminal_list` | No arguments |
| `user_terminal_read` | `id: string, lines?: integer` |
| `create_goal` | `objective: string, max_goal_rounds?: number` |
| `get_goal` | No arguments |
| `update_goal` | `goal_id: string, revision: number, action: string, objective?: string, max_goal_rounds?: number, blocked_reason?: string` |
| `schedule_create` | `title: string, prompt: string, rrule: string, target: string` |
| `schedule_edit` | `id: string, action: string, title?: string, prompt?: string, rrule?: string, target?: string, active?: boolean, expectedUpdatedAt?: string` |
| `schedule_list` | `active?: boolean, limit?: integer, offset?: integer` |
| `schedule_view` | `id: string` |
| `lsp` | `operation: string, file_path: string, line: number, character: number` |
| `ralph` | `objective: string, maxRounds?: number` |
| `skill` | `name: string` |
| `session_event_read` | `session_id?: string, seq: integer, before?: integer, after?: integer` |
| `session_event_search` | `session_id?: string, query: string, seq_from?: integer, seq_to?: integer, time_from?: string, time_to?: string, event_types?: array, surfaces?: array` |
| `session_event_trace` | `session_id?: string, seq: integer` |
| `session_search` | `query: string, session_ids?: array, created_at_from?: string, created_at_to?: string, parent_session_ids?: array, include_root_sessions?: boolean, availability?: array, event_seq_from?: integer, event_seq_to?: integer, event_time_from?: string, event_time_to?: string, event_types?: array, event_surfaces?: array` |
| `session_trace` | `session_id?: string` |
| `subagent_oar` | `runtime: string, description: string, name?: string, prompt: string, cwd?: string` |
| `list_subagent_models` | `provider?: string, model?: string` |
| `subagent` | `cwd?: string, description: string, name?: string, prompt: string` |
| `interrupt_agent` | `agent: string` |
| `list_agents` | No arguments |
| `send_message` | `agent: string, message: string` |
| `wait_agent` | `timeout_ms?: integer` |
| `job_kill` | `job_id: string, reason?: string` |
| `job_list` | No arguments |
| `job_output` | `job_id: string, wait?: boolean, timeout_ms?: number` |
| `team_task_create` | `subject: string, description: string, blocked_by?: array, write_scopes?: array` |
| `team_task_get` | `task_id: string` |
| `team_task_list` | `status?: string, owner?: string, unowned?: boolean, ready?: boolean, cursor?: integer, limit?: integer` |
| `team_task_update` | `task_id: string, expected_revision: integer, action: string, subject?: string, description?: string, blocked_by?: array, write_scopes?: array, owner?: string` |
| `todo_write` | `todos: array` |
| `working_directory` | `cd?: string` |
| `create_worktree` | `name?: string, from?: string` |
| `workflow` | `script: string, meta: object, args?: object, run_in_background?: boolean` |
| `load_workspace_dependencies` | No arguments |
| `web_fetch` | `url: string` |
| `web_search` | `queries: array` |

</details>

## 6. Reasoning, media and artifacts

DSH `reasoning` maps to a thinking block in the portable view. When present, the `pi-ai` v2 replay envelope records API/provider/model, block types, signatures and redaction state. Provider and prefix checks still govern replay. Native image blocks refer to attachment IDs. The DeepSeek encoder needs a resolvable image version and, in file-ID mode, an uploaded file ID. Text-only migration evidence cannot establish that a receiver owns these service handles.

## 7. Skills, instructions and subagents

The plugin implements `/cap` in the host command dispatcher. Project instructions and captured resources can be loaded again in the destination workspace. The prompt reflects the receiving tool and skill configuration. `delegationDepth`, subagent IDs, job IDs and scheduling records describe the source runtime. A historical `subagent` call does not launch another agent during import. [Plugin](../../integrations/dsh/index.ts)

## 8. Mapping to and from the Capsule image

| Native state | Capture → image | Image → receiver |
| --- | --- | --- |
| Selected user/assistant text | Ordered view after surface folding | Native `user/message` and `assistant/message` |
| Calls, output, errors | Paired by call ID | Destination dialect plus native trace rows |
| Replaced surface, stream details, replay signatures | Sanitized native event segments | Homogeneous restore can replay source events. Foreign view contains only the effective surface |
| Runtime prompt, queue and model | Header, model and recovery changes | Desktop selects its own model and registers a fresh identity |

## 9. Version evolution

| Harness Version | Schema change observed | Capsule handling |
| --- | --- | --- |
| `0.2.2-rc.3` | Released v4 event log, mutable surface and framed Desktop persistence | Pin upstream codec and check native pool enumeration, strict replay and encoder continuation |
| `0.3.0-rc.3` | Session-store and persisted session-data services; default JSONL v4 persistence | Native plugin save, load, continuation and CLI discovery/save verified with a mock model |
| `0.3.0-rc.4` | JSONL v4 by default, optional SQLite and retained JSONL after migration | Verify both plugin and offline paths, including the second turn after migration |
| Other valid producer labels | Exact layout cannot be inferred from semver | Validate actual header, events, frame completeness and closed checkpoint |
