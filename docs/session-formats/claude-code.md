# Claude Code project transcripts and request archives

| Version and provenance | Value |
| --- | --- |
| Spec Revision | 1.1.0 |
| Last Verified Date | 2026-12-18 |
| Analyzed Harness Version | `2.1.332` · official Claude Code CLI and in-chat skill · project JSONL and Messages request archive · CLI `2.1.352` (latest audit) |
| Verification Status | Partial / Preview |
| Capsule Adapter Entrypoints | [Checkpoint reader](../../src/claude-checkpoint.ts) · [Request archive](../../src/claude-transcript.ts) · [Discovery](../../src/harnesses/claude/adapter.ts) · [Projector](../../src/harnesses/claude/import.ts) · [Dialect](../../src/migration/conversion/dialect.ts) · [Restore](../../src/desktop-restore.ts) |

## 1. Storage layout and workspace indexing

On macOS and Linux the receiving path is `${CLAUDE_CONFIG_DIR:-~/.claude}/projects/<project-key>/<session-uuid>.jsonl`. `claudeProjectDirectory` replaces every non-ASCII-alphanumeric UTF-16 code unit in `cwd` with `-`. For a key longer than 200 characters, keep the first 200 and append `-` plus a base-36 checksum of the original cwd. Verify `cwd` inside the transcript and allow discovery through linked worktrees. The receiving CLI selects the project and resumes by session UUID. There is no DSH-style live-registration receipt or cross-host pagination database for this writer.

## 2. Envelope and event stream

Native rows have several independent identities. A graph node has `uuid,parentUuid`, a project has `cwd`, and a conversation has `sessionId`. A provider message can span several rows. Example user node:

```json
{"type":"user","uuid":"00000000-0000-4000-8000-000000000002","parentUuid":null,"sessionId":"00000000-0000-4000-8000-000000000001","cwd":"/work/demo","version":"2.1.332","isSidechain":false,"message":{"role":"user","content":"Check the table."}}
```

`api-request-shape` binds system and tool arrays. `api-request-blob` addresses effective messages by digest. `api-request` references a base request, retained prefix, suffix and request shape. `attachment` is a chain node. Other observed rows include `queue-operation`, `atis-latch`, `cost-state`, `mode`, `tools-used`, `last-prompt` and `custom-title`. Capsule verifies archive references and recomputes hashes after sanctioned path replacements. Claude Code 2.1.352 can include an empty system message carrying only `output_config.effort`. The native archive retains this setting. The portable conversation omits the empty message and rejects additional fields or content on that record.

## 3. Turn lifecycle and serialization

A linked unanswered follow-up, queued request or streaming reply can use the previous completed assistant row. Both the request archive and the selected transcript stop there. A first unanswered request or a confirmed interruption retains the human text on the linked main branch. Exclude the interruption notice, queued drafts, incomplete requests and partial responses. A branch change, API error or compaction boundary clears this fallback. The verified rate-limit path retains its separate checks.

Use main-chain ancestry and the completed assistant leaf. Rows for thinking, text and tool use sharing a provider message ID must be grouped in API block order before verifying its digest. An `end_turn` or other supported terminal checkpoint must agree with queue and pending calls. A user row may be a tool result. `system/compact_boundary` and `isCompactSummary` identify compacted context, subject to the reader's structural checks. In a transcript-only capture, attachments without the requisite request archive are refused. An open caller can checkpoint the preceding closed turn only after caller identity and prior effects are checked. Completed read-only skill discovery and retries are covered. [Checkpoint tests](../../test/claude-checkpoint.test.ts)

A compact boundary has `parentUuid:null`, an existing main-chain `logicalParentUuid` and `compactMetadata.trigger` equal to `manual` or `auto`. The current reader refuses a non-current Claude leaf without a native fork. For an archived request, resolve `shapeHash`, verify that `keep` is within the `base` request, then resolve `tail` and recompute `requestDigest` over `params`, shape and the assembled messages. A cut or withheld request cannot prove the effective prefix.

Claude 2.1.352 retains the project-bound transcript, archived request shape and block references in a native loopback integration test. A new `api-request-route` classification uses `provider:"customEndpoint", credential:"key"` for an API-key-configured custom endpoint. It joins the previously observed `customEndpoint/token` and `unrecorded/unrecorded` pairs. The credential field is a categorical label. The four-field row (`type`, `sessionId`, `provider`, `credential`) stays in the native archive; any extra payload or unknown label is rejected. A restored chat resumed with the official CLI against the loopback Messages endpoint, and its next request retained the original Read tool result and reply. The skill and `--resume <uuid>` contract continue to use the receiving profile. [Route fixture](../../test/claude-checkpoint.test.ts)

## 4. Ambient context and human input

`isMeta`, `isCompactSummary` and `isSidechain` distinguish injected content, retained summaries and auxiliary branches. The Messages request archive can flatten several user rows into one wire message. Sparse coordinates preserve which text was hidden or summarized when deriving the portable view. `<system-reminder>`, `<ide_opened_file>` and `<ide_selection>` are recognized outer envelopes. A human explanation alongside a closed reminder survives. Preserve code examples that quote these tags. [Shared ambient catalog](README.md#ambient-catalog)

## 5. Tool calls and results

Tool roster: `Agent`, `Bash`, `Edit`, `Glob`, `Grep`, `LS`, `ListAgents`, `MultiEdit`, `Read`, `ReportFindings`, `ScheduleWakeup`, `Skill`, `Task`, `TaskCreate`, `TaskList`, `TaskUpdate`, `TodoWrite`, `ToolSearch`, `Workflow`, `Write`.

`tool_use` has `id,name,input`. The matching user `tool_result` has `tool_use_id`, text or typed content, and optional `is_error`. Capsule flushes accumulated text before emitting the independent `toolResult`. Orphans and duplicate open IDs invalidate a checkpoint. `Read` uses `file_path` plus optional window controls, `Edit` uses `file_path,old_string,new_string` and optional `replace_all`, and `Write` uses `file_path,content`. `Bash` takes `command`. Historical tool uses remain typed blocks for the client UI. For discovery-controlled tools, MCP servers and extension-specific schemas, the declaration in the captured request is authoritative. `DeferredToolPlaceholder` was observed on the wire. It is not a portable action. [Dialect contracts](../BUILTIN-TOOL-DIALECTS.md)

For imported `Bash` history, Capsule can retain a versioned `capsuleProcessStatus` on the transcript row, outside the Messages payload. Transcript-only capture checks the import marker and matching tool ID. A readable note can accompany a Codex exit event or unknown Desktop outcome. The reader never derives an exit code from that note. A provider request archive need not preserve the row annotation. [Synthetic round trip](../../test/codex.test.ts)

## 6. Reasoning, media and artifacts

A `thinking` block can carry a `signature`. `redacted_thinking.data` maps to an empty redacted thinking block retaining the opaque payload. Foreign import must account for the receiver's signature and provider requirements. The native replay experiment checked equality of a synthetic signature across relocation. This measures byte preservation, not provider acceptance of a minted signature. Attachment rows and request-only metadata require an archive capable of resolving their contents. [Verified native request fields](../reports/claude-code-migration.md)

## 7. Skills, instructions and subagents

Root `CLAUDE.md` and `CLAUDE.local.md` markers reached the first native request in the resource probe. Reading a nested directory activated its `CLAUDE.md` for a later request. A project `.claude/skills/` description or `.claude/commands/` command name can be present before the resource body is loaded. `/cap` invokes a configured command/skill. Treat `isSidechain` separately from main-chain ancestry. A resumed parent session does not restart a running child agent.

## 8. Mapping to and from the Capsule image

| Native state | Claude → image | Image → Claude or another host |
| --- | --- | --- |
| Main-chain user and assistant text | Ordered view plus sparse provenance | Native `user`/`assistant` rows or foreign equivalents |
| `tool_use` and `tool_result` | ID, name, object input, output and error | Native paired blocks with translated vocabulary |
| Request digests, cache layout, signed thinking | Verified native archive where present | Same-host regeneration rebinds paths and identities. Foreign signatures have receiver-specific rules |
| Sidechains, bookkeeping, injected text | Source records and visibility metadata | Main chat displays authored text. Device identity is chosen by receiver |

The official 2.1.332 replay exercised native continuation, next-request construction and file writing. The four-host matrix distinguishes paid continuations *from* Claude from replay continuations *into* Claude. A passing replay does not attest to paid provider-side signature validation. [Route evidence](../MIGRATION-MATRIX.md)

## 9. Version evolution

| Harness Version | Schema change observed | Capsule handling |
| --- | --- | --- |
| `2.0.9` | Synthetic transcript-only compatibility fixture | Structural checkpoint validation with a smaller provable context |
| `2.1.332` | Native request archive and grouped streamed blocks | Next-request equality checked in the official CLI with a loopback provider |
| `2.1.352` | Custom endpoint key classification in request routing; official CLI request archive and resume | Keep the enumerated routing row peripheral and validate its exact shape |
| Other valid producer versions | Record grammar may evolve within a project | Validate each row. Preserve recognized peripheral metadata and reject ambiguous semantic boundaries |
