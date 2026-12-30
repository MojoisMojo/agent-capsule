# Pi session tree

| Version and provenance | Value |
| --- | --- |
| Spec Revision | 1.1.1 |
| Last Verified Date | 2026-12-21 |
| Analyzed Harness Version | `1.5.2` · `90ed3e3b14b58c48193a467e4d5af035570ce56d` · coding-agent TUI, extension and SDK · JSONL v3 · `1.10.0` (latest audit) |
| Verification Status | Production Verified |
| Capsule Adapter Entrypoints | [Discovery](../../src/harnesses/pi/adapter.ts) · [Linear reader](../../src/pi-linear-spool.ts) · [Tree projector](../../src/worker.ts) · [Receiver](../../src/harnesses/pi/project.ts) · [Dialects](../../src/tool-dialects.ts) · [Restore](../../src/desktop-restore.ts) |

## 1. Storage layout and workspace indexing

On macOS, Linux and Windows, the native destination is `${PI_CODING_AGENT_DIR:-~/.pi/agent}/sessions/<cwd-key>/<timestamp>_<id>.jsonl`. Capsule removes the first path separator, replaces remaining slash, backslash and colon with hyphens and wraps the result in `--`. Timestamps in filenames replace colons and dots with hyphens. `cwd` in the first record identifies the project. Discovery also resolves linked Git worktrees. An encoded directory alone is insufficient evidence of identity. There is no pagination database or compression requirement for this destination. Capture reads a private snapshot. The extension waits for idle before using the current session manager.

Pi 1.10.0 also supports a flat custom session directory: `--session-dir` takes precedence over `PI_CODING_AGENT_SESSION_DIR`, followed by project `.pi/settings.json` and agent `settings.json` property `sessionDir`. Relative settings paths resolve from the workspace. Capsule discovers JSONL files directly in the configured directory and still considers older bucketed logs; it checks each header's actual cwd. Native restoration publishes into the receiving configured flat directory when present. If the directory was supplied only through Pi's command-line flag, expose it as `PI_CODING_AGENT_SESSION_DIR` to a separate Capsule CLI invocation. Pi's extension uses the running session manager for current-chat capture. The 1.10.0 native extension was loaded and its save, load and continuation executed with a loopback model. Pi 1.8 and later open an explicit session file while resolving the storage directory for subsequent sessions from the configured/default location. [Discovery tests](../../test/session-discovery.test.ts) · [Restore tests](../../test/receiving-project.test.ts)

Discovery resolves `sessionDir` independently for each linked Git worktree and scans a shared directory once. Each session still belongs to the workspace recorded in its header.

When `cap load --into` creates a project, Capsule reads its restored Pi settings before publishing the session. A project-supplied `sessionDir` must resolve inside that project, including through symbolic links. To use an external directory, set `PI_CODING_AGENT_SESSION_DIR` on the receiving machine. Existing projects retain their local configuration during import.

## 2. Envelope and event stream

Each JSON line after the header is a tree entry. `id` identifies an entry, `parentId:null` starts a path, and two IDs with the same parent can be alternative continuations. Times on entries are ISO strings. Message timestamps use epoch milliseconds. Example prefix:

```jsonl
{"type":"session","version":3,"id":"demo","timestamp":"2000-01-01T00:00:00.000Z","cwd":"/work/demo"}
{"type":"message","id":"u1","parentId":null,"timestamp":"2000-01-01T00:00:00.000Z","message":{"role":"user","content":[{"type":"text","text":"Check the table."}],"timestamp":0}}
```

Other pinned entry types are `model_change`, `thinking_level_change`, `usage`, `compaction`, `branch_summary`, `custom`, `custom_message`, `label`, `session_info` and `context_edit`. The header is outside the entry ancestry. [Upstream entry definitions](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/session-manager.ts)

## 3. Turn lifecycle and serialization

For a pending or aborted turn, follow the active parent chain to the latest assistant message with `stopReason: "stop"` and no tool call. A running follow-up stops at that entry. For a first pending turn or a stopped reply, append just the submitted user text from this ancestry. Sibling branches and partial responses cannot supply the question. Explicit leaf selection retains its own branch semantics.

Select a leaf and walk its parents before assembling the prompt. A `compaction` has a summary and `firstKeptEntryId`. A `context_edit` can change the contribution of earlier entries. A branch summary belongs to a path. Reading the last N physical lines cannot reconstruct any of these operations reliably. The linear fast path hands complex trees to the indexed projector. Built-in upstream operations include `projectContextEntry`, `convertToLlm` and `getCurrentSystemMessage`. Capture needs a completed assistant checkpoint. After import, every synthesized entry (including `session_info`) becomes the parent of the next one.

For a private `-c text` save without `--turns`, an empty assistant response with `stopReason: "error"` followed by an identical resubmission of the text prompt counts as a failed attempt. The saved view keeps the retry, reports the number of skipped attempts and retains the source turn numbers. Distinct questions and incomplete tool rounds still require a valid checkpoint. Explicit turn selection uses the original turn numbers.

### Offline History

`cap recall --local --harness pi` follows the last persisted entry and its parents, matching the path Pi reopens from disk. A selection held only in a running client is invisible until it writes an entry. A metadata entry can select a path without contributing text. A missing parent marks the result partial and ends the walk. Edits and omissions affect only their own descendants. History retains authored turns across compaction and leaves out summaries, tool records and thinking.

Default search and annual totals use the active path. Use `cap history --harness pi` to find its History ID, then `cap history --branches MAIN_ID` to list its other paths or `cap history "phrase" --branches MAIN_ID` to search them. Each preview uses the last user turn. Open a branch with `cap history --session BRANCH_ID` to see its own text in order, including shared earlier turns. `cap history --harness pi --include-internal` also finds branches when the current path has no visible text.

History stores alternate paths in plaintext, including earlier wording that may differ from the current branch. Pi History exports and SSH collection include them. A skipped main version skips its new branches, while `--on-conflict keep-both` keeps each version's links separate. Per tree, alternate walks stop before exceeding 500,000 entry visits or 512 MiB of visible text. Affected sessions report a gap and only complete paths are saved. [Branch tests](../../test/pi-history.test.ts)

## 4. Ambient context and human input

The Pi resource loader builds system context from project instructions, skills and tool declarations. Extensions can supply model context or UI messages. Treat a `custom` state entry separately from a `custom_message` with `display:false`, which may contribute to the prompt. An imported compaction summary uses `customType:'capsule.compaction-summary'` with display off. The receiver names an imported session from the first cleaned user message. The shared [ambient catalog](README.md#ambient-catalog) applies to text carried in from Desktop clients.

## 5. Tool calls and results

Tool roster: `bash`, `edit`, `find`, `grep`, `ls`, `powershell`, `read`, `write`.

Default coding tools are `read`, `bash`, `edit` and `write`. The other names are optional. Assistant content uses `{type:'toolCall',id,name,arguments}` with an object-valued `arguments`. A `toolResult` message has `toolCallId`, `toolName`, `content` and `isError`. Preserve multiple calls and their identities separately. A tool result can carry `nestedCalls:{complete,calls}` with bounded child call IDs, names, arguments or byte counts, statuses and durations. These are historical metadata for its one outer call, without independent result records or model-visible child calls. The native archive preserves them. [Synthetic regression](../../test/schema-drift.test.ts) A read takes `path` and optional `offset`/`limit`. Its result is raw text plus any clipping footer. An edit takes `path` and `edits:[{oldText,newText}]`. Compound edits need all matches validated together. Full writes take `path,content`. The bash result combines stdout and stderr and marks a non-zero exit as an error. The receiver stores tool nodes in its tool UI, separately from assistant text. [Remaining signatures and output conventions](../BUILTIN-TOOL-DIALECTS.md)

| Tool | Accepted input at this pin |
| --- | --- |
| `read`, `write` | `path, offset?, limit?` (one-based start line) or `path, content` |
| `edit` | `path, edits:[{oldText,newText}]` |
| `bash`, `powershell` | `command, timeout?` (seconds) |
| `grep` | `pattern, path?, glob?, ignoreCase?, literal?, context?, limit?` |
| `find`, `ls` | `pattern, path?, limit?` or `path?, limit?` |

These are the built-in coding tools. An extension can register a different schema with the same name. The [upstream tool factories](https://github.com/earendil-works/pi/tree/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools) specify types, truncation behavior and result details.

## 6. Reasoning, media and artifacts

An assistant message carries provider, API, model, stop reason, usage and ordered content blocks. `thinking` can carry a signature, as can text or thought blocks in provider-specific replay. The DSH bridge projects available provenance into a `pi-ai` replay envelope. A replay signature has meaning only within the relevant model and prefix. Image blocks or tool-returned media require a compatible destination block and content. An unsupported block must not silently become fictional assistant prose.

## 7. Skills, instructions and subagents

`AGENTS.md`, resource directories and extension hooks influence the next request. The current run supplies actual executable tools. A `custom` entry can hold plugin-owned data such as an imported todo snapshot. A subagent extension's opaque state is not a portable child-process handle. `/cap` is installed by the Pi extension, which switches the active session through the host. [Extension](../../integrations/pi/index.ts) · [Native request experiment](../reports/pi-migration.md)

## 8. Mapping to and from the Capsule image

| Native state | Pi → image | Image → Pi or another host |
| --- | --- | --- |
| Authored text and paired results | Ordered effective branch in `view.messages` | Same text or dialect-adjusted tool result |
| Native branches, compaction boundaries, context edits | v3 segments plus selected `leafId` | Pi can recover the tree. Foreign receivers get the selected effective context |
| Provider metadata, signatures | Native record and supported view blocks | Replay only where valid for the receiving provider |
| Imported workflow state | Captured resources and folded todo state | Resource loader and Pi `custom` state. Target supplies installed extensions |

## 9. Version evolution

| Harness Version | Schema change observed | Capsule handling |
| --- | --- | --- |
| `1.5.2` | v3 append tree with entry-level context edits, branch and compaction semantics | Project against pinned APIs and check the next native request, including JSON property order |
| `1.10.0` | JSONL v3 remains; flat custom storage, revised session-directory behavior, optional nested call receipts | Discover and restore configured flat directories; retain nested tool metadata and paired outer call |
| Other producer versions | A valid label may still produce an incompatible tree | Check native header, selected-leaf ancestry and projection before claiming compatibility |
