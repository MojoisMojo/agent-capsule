# Codex rollout and Desktop history

| Version and provenance | Value |
| --- | --- |
| Spec Revision | 1.1.0 |
| Last Verified Date | 2026-12-18 |
| Analyzed Harness Version | `0.135.0` · `4daceea869704f9f35e0a3949fc34711ef978a4e` · CLI Responses rollout and Desktop app-server · `0.166.0-alpha.6` Desktop schema · CLI `0.179.0` (latest audit) |
| Verification Status | Production Verified |
| Capsule Adapter Entrypoints | [Reader and projector](../../src/codex-rollout.ts) · [Discovery](../../src/harnesses/codex/adapter.ts) · [Calls](../../src/harnesses/codex/calls.ts) · [Dialect](../../src/migration/conversion/dialect.ts) · [Desktop receiver](../../src/harnesses/codex/receiver.ts) |

## 1. Storage layout and workspace indexing

Both platforms use `${CODEX_HOME:-~/.codex}/sessions/YYYY/MM/DD/rollout-<timestamp>-<uuid>.jsonl`. A Desktop conversation can name a managed worktree as `cwd` and the primary checkout in `runtime_workspace_roots`. Scoped discovery matches canonical `cwd` or declared `runtime_workspace_roots` exactly against the workspace and its linked Git worktree roots; subdirectories alone do not match. Discovery and capture read plain JSONL and Zstandard archives (`.jsonl.zst` or `.jsonl.zstd`). Frozen ancestor byte offsets refer to decompressed JSONL. The original files stay in place and the receiver gets plain JSONL. Capture requires a stable, complete prefix. The app-server's paginated UI has a separate item index. Copying only its provider-facing log into a new profile can yield an empty chat window. [Desktop tests](../../test/codex-desktop.test.ts)

## 2. Envelope and event stream

A row has `timestamp`, `type` and `payload`. The first row must be `session_meta` with a UUID `id`, `timestamp`, `cwd`, `originator` and an admissible `cli_version`. Optional producer fields include `source`, `model_provider`, `base_instructions`, `dynamic_tools` and Desktop workspace roots. A synthetic user row:

```json
{"timestamp":"2000-01-01T00:00:01Z","type":"response_item","payload":{"type":"message","role":"user","content":[{"type":"input_text","text":"Check the table."}]}}
```

`response_item` supplies model history. `event_msg` can supply lifecycle, UI and tool progress. `turn_context` describes a turn's environment. `compacted` changes effective history. Observed peripheral top-level types include `world_state`, `inter_agent_communication_metadata` and `token_usage_record`. `response_item.additional_tools` declares tools. It does not issue a call. The [reader](../../src/codex-rollout.ts) is the enumerated subtype and shape reference.

## 3. Turn lifecycle and serialization

When a later turn is open, discovery and capture use the last paired completion in the same rollout. For a self-contained rollout with a first pending or explicitly aborted turn, append only its submitted user text to the verified prefix. Prefer the submitted event over the model input copy. Exclude host envelopes, incomplete output and tool calls. They choose the newest usable compaction within that prefix. A new fork can reuse the exact frozen parent range if it ends with a verified completion. Parent files retain their declared byte and ordinal boundaries. The reader validates the selected history before publishing it.

`task_started`/`turn_started` opens a turn, `task_complete`/`turn_complete` or `turn_aborted` closes it. Function and custom tool calls must pair exactly once by `call_id`. Duplicate headers, dangling calls, unresolved `history_base` and unknown explicit schema versions fail admission. A `compacted` operation needs usable replacement history or a readable summary. A provider `compaction` item with `encrypted_content` alone cannot supply that replacement. A valid self-capture can truncate a read-only caller tail to a prior completed business turn. `CODEX_THREAD_ID`, workspace and the observed caller chain establish identity. A source edit in that tail prevents truncation. [Checkpoint](../../src/sessions/caller/checkpoint.ts)

For Desktop import, choose the receiving profile's `model_provider` from `config.toml`, set interactive `source:'cli'`, and rebind affected thread metadata. Paginated histories use the file-backed `legacy` mode with synthesized user/agent UI events from completed items. Capsule derives display events for `WebSearch`, `FileChange`, `McpToolCall`, `ImageView` and `ImageGeneration` when the original item supplies the required fields. It pairs matching events within each turn and keeps the original items. A standalone `web_search_call` supplies no display event. Codex decides which command, dynamic tool and image-view cards to display. [Display tests](../../test/codex-import-presentation.test.ts)

A Desktop app-server control at `0.167.0-alpha.4.1` listed, read and resumed an imported synthetic conversation. The pagination regression compares the authored user/agent turns returned by `thread/read(includeTurns:true)` with the expected body as well as looking up its ID in `thread/list`. A sidebar preview alone would miss a lost history body. [App-server regression](../../test/regression-corpus/RC-005-codex-custom-provider-and-paginated-history/read-history.py)

## 4. Ambient context and human input

The [ambient catalog](README.md#ambient-catalog) lists each reserved wrapper and the fence/line-boundary rule. In particular, `<environment_context>` can contain filesystem roots, permission settings and subagents. `<external_browser_tabs>` can contain a browser packet. Codex file mentions contribute the actual question or `@basename`. A skill mention, ordinary inline XML and the user's fenced code keep their literal text. `response_item.agent_message` can carry inter-agent encrypted content and does not represent a visible assistant reply.

## 5. Tool calls and results

Tool roster: `apply_patch`, `create_goal`, `exec`, `exec_command`, `followup_task`, `get_goal`, `js`, `js_repl`, `js_reset`, `list_agents`, `request_user_input`, `request_user_input_async`, `send_message`, `shell`, `shell_command`, `sleep`, `spawn_agent`, `tool_search`, `update_goal`, `update_plan`, `view_image`, `wait`, `wait_agent`, `web_search`, `write_stdin`.

`function_call` carries `name`, `call_id` and a JSON **string** `arguments`. `custom_tool_call` carries verbatim `input` instead. Output types are `function_call_output` and `custom_tool_call_output`. For example, `exec_command` uses `cmd` and optional `workdir`, while `write_stdin` addresses a live terminal session. A terminal handle cannot transfer. The patch parser recognizes file operations and hunks in `apply_patch` input. Signatures and supported transactions are detailed in the [dialect spec](../BUILTIN-TOOL-DIALECTS.md) and [patch parser](../../src/harnesses/codex/patch.ts).

Codex records a provider-hosted web search as a standalone `web_search_call`. Its optional action can be `search` (one query or a list), `open_page`, `find_in_page` or `other`. There is no separate tool output. Codex restores retain the original item, including inside replacement history. Other clients keep it in `source-native.jsonl` and omit it from the portable conversation. [Search and checkpoint tests](../../test/codex-checkpoint-boundary.test.ts)

| Other Responses items | Compatibility |
| --- | --- |
| `local_shell_call` | Match its `function_call_output` by `call_id`, falling back to the legacy item ID. Commands with a source user or environment stay bound to the source. |
| `tool_search_call` and `tool_search_output` | Match client operations by ID and execution mode. Server records can omit the ID. Returned declarations stay in the native archive and grant no tools to the receiver. |
| `image_generation_call` and named text observations | Preserve hosted image results and notifications with an item ID in native history. Neither completes a pending function call. |
| `compaction_trigger` and `context_compaction` | Retain provider markers. Only a rollout `compacted` row replaces effective history. |
| `input_audio` | Preserve the audio URL or file reference. Foreign receivers report media requiring native reloading. |

For recognized `exec`/`js_repl` wrappers, extract the recorded `tools.exec_command` invocation and parse its `chunk_id`, wall time, exit status and `output` frames. Fold supported output into a paired historical tool result. Arbitrary JavaScript, subagent actions and external MCP calls have source-specific meaning. Retain provenance instead of executing the snippet or rendering the script as assistant text. [Wrapper grammar](../../src/harnesses/codex/shell-trace.ts)

For built-in shell calls, the View records `details.processStatus` as `exited` with an integer exit code, `running` or `unknown`. A unique `exec_command_end` for the call takes precedence even if it follows the result. Ambiguous or malformed completions leave the exit unknown. Without a native completion, Capsule can use a matching imported record or a complete header before the output boundary. A script that prints only `.output` supplies no exit evidence. A tool error and a child process exit are separate facts.

Converted rollouts can carry an optional, versioned `capsuleProcessStatus` on an imported result row outside the provider payload. It records historical information, confers no permissions and can be discarded by the host. Calls-only selection drops output and codes and can retain a bound `capsuleOmittedError` flag. Text selection drops tool results entirely. [Synthetic capture tests](../../test/codex.test.ts) · [Selection tests](../../test/workflow.test.ts)

## 6. Reasoning, media and artifacts

`reasoning.summary` or `reasoning.content` supplies text. The source item rides on `codexReasoning` for native reconstruction. Opaque ciphertext stays scoped to the source provider. An `input_image` retains its typed payload in the view. Foreign serializers differ in which image representations they admit. Selection of a distillation window precedes validation of selected media. Provider counts record historical usage. Reading a rollout requires no inference.

The 0.179.0 Linux CLI was exercised against a scripted loopback Responses endpoint with a native shell tool and a restored continuation. The next request contained the tool receipt and preceding assistant reply. The official app-server also listed and resumed imported synthetic histories. The rollout remains JSONL with the same lifecycle, response items, tool ID pairs and peripheral settings, item and usage events. The installed version can be checked by `codex --version`; `cap setup --skills` installs the skill and `cap doctor` reports the detected version against the pinned baseline.

Opaque `reasoning.encrypted_content` uses an observed Fernet token encoding. A credential-like substring in such a structurally valid token can occur by chance. Capsule preserves the token byte-for-byte in validated native reasoning items and their projected reasoning block, including compaction replacement history and frozen ancestor segments. Other JSON fields use normal credential scrubbing. If an older capsule contains a token with a redaction marker, restore omits the affected reasoning item and records a recovery note. For paginated ancestors a warning occupies the original ordinal, and aligned replacement metadata is filtered with its item. The source capsule is preserved. [Synthetic regressions](../../test/codex-checkpoint-boundary.test.ts) · [Lineage regression](../../test/codex-lineage.test.ts)

## 7. Skills, instructions and subagents

Codex can inject `AGENTS.md`, installed skills, permission context and dynamic registrations. `$cap` invokes an installed skill. Neither a mention nor a previous dynamic tool definition installs executable code into a receiver. Rollouts can carry `parent_thread_id` or inter-agent deliveries. A self-contained rollout and an externally inherited thread prefix have different admission outcomes. [Source skill](../../skills/codex/SKILL.md)

## 8. Mapping to and from the Capsule image

| Native state | Capture → image | Image → receiver |
| --- | --- | --- |
| Declared human text, assistant text | Ordered visible messages with roles | Target chat and model history with supported blocks |
| Calls, result frames, patches | IDs and source rows plus translated view | Native target tool records or archived source operations |
| UI events, telemetry, provider reasoning | Native segments, supported reasoning metadata | Selective replay. New host generates its own UI events |
| Paginated thread and provider identity | Source header retained | Rebound provider and file-backed UI history. Source's private index stays on source |

## 9. Version evolution

| Harness Version | Schema change observed | Capsule handling |
| --- | --- | --- |
| `0.116.0` | Earlier CLI rollouts compared in compatibility fixtures | Validate the concrete record shape |
| `0.135.0` | Pinned CLI Responses rollout | Native replay checked at provider boundary |
| Desktop through `0.166.0-alpha.6` in audited sample | Extra declarations, inter-agent metadata, skill/UI packets and paginated histories | Preserve native rows, project validated semantic events, hydrate readable chat |
| CLI `0.179.0` | Same rollout and app-server resume contract in native loopback tests; opaque reasoning can contain key-like ciphertext | Preserve valid encrypted reasoning, omit previously damaged reasoning from the receiver with an audit note |
| Other valid semver | A peripheral event may arrive before a parser update | Archive safe metadata and record it. Reject unrecognized history operations |
