# Antigravity conversation stores and full transcript mirror

| Version and provenance | Value |
| --- | --- |
| Spec Revision | 1.1.0 |
| Last Verified Date | 2026-12-18 |
| Analyzed Harness Version | `agy 1.5.20` · Google SDK `0.1.24` · Desktop schema inventory · `desktop-transcript-full/1` (Capsule reader profile) · CLI `1.6.0`; Hub `2.42.0` (latest release listing) |
| Verification Status | Partial / Preview |
| Capsule Adapter Entrypoints | [Discovery and reader](../../src/harnesses/antigravity/source.ts) · [Index](../../src/harnesses/antigravity/index-db.ts) · [Projection and ordering](../../src/harnesses/antigravity/steps.ts) · [Dialect](../../src/harnesses/antigravity/dialect.ts) · [Workspace attachment](../../src/harnesses/antigravity/attach.ts) |

## 1. Storage layout and workspace indexing

On macOS and Linux the default root is `~/.gemini/antigravity`; `CAPSULE_ANTIGRAVITY_HOME` overrides it. The catalog also recognizes `.gemini/antigravity-cli` and `.gemini/antigravity-ide`. The macOS application support directory holds Electron state. Desktop detection does not require an `agy` executable. `conversation_summaries.db` is a SQLite/WAL index. `conversation_summaries` binds `conversation_id` to `workspace_uris`, `step_count`, status and parent/nesting metadata. The reader requires one local file URI, matches its canonical directory against linked worktrees and checks the index again after capture. Uncommitted or advancing state can make the index and mirror disagree.

`conversations/<uuid>.db` contains `trajectory_meta`, `trajectory_metadata_blob`, `steps` and per-step metadata tables. `steps.idx` orders native steps. The inventory includes `step_type`, `status`, `step_format`, `has_subtrajectory` and BLOBs such as `step_payload`, `metadata`, `permissions`, `task_details`, `render_info` and `error_details`. The summaries store may additionally have a `conversation_parents` relation, full-text search index and binary `agyhub_summaries_proto.pb`. Capsule does not write those databases to add foreign chat history.

## 2. Envelope and event stream

Desktop inventories use UUIDs, while the SDK probe also produced a 32-hex identifier. The SDK's independent `save_dir` contains a trajectory database and its `app_data_dir` contains brain mirrors. A successful SDK write does not register a conversation in a running Desktop profile. On the CLI the foreground tool can expose `ANTIGRAVITY_CONVERSATION_ID` and `ANTIGRAVITY_TRAJECTORY_ID`; the verified caller matches these against the root trajectory before selecting a prefix.

Read `brain/<uuid>/.system_generated/logs/transcript_full.jsonl`. The compact `transcript.jsonl` can advertise `truncated_fields`; listing it does not make it a complete capture source. A minimal synthetic mirror row:

```json
{"step_index":0,"source":"USER_EXPLICIT","type":"USER_INPUT","status":"DONE","created_at":"2000-01-01T00:00:00Z","content":"Check the table."}
```

`MODEL/PLANNER_RESPONSE` supplies `content`, `model`, optional `thinking`, token counters and `tool_calls:[{name,args}]`. The verified SDK mirror includes `MODEL/VIEW_FILE` and `MODEL/CODE_ACTION` receipts. `MODEL/GENERIC` and `MODEL/RUN_COMMAND` are other admitted result kinds. `SYSTEM/SYSTEM_MESSAGE` and `SYSTEM/ERROR_MESSAGE` are source events. [Sanitized SDK rows](../../test/fixtures/antigravity/sdk-0.1.24-parallel.jsonl)

## 3. Turn lifecycle and serialization

Full capture starts at logical step zero. Reorder early arrivals in a disk-backed index and reject gaps or duplicate indices. A real parallel fixture appended `0,2,1,3,4,5,6`. A result must match one pending tool. For parallel `GENERIC` receipts without a unique type match, see the [native identity checks](#5-tool-calls-and-results). Require a successful terminal planner reply, a human turn, no unresolved calls and a matching indexed count. A GENERIC receipt whose mirror is RUNNING can be admitted only when the corresponding native step is terminal and its root, index, status and call descriptor match; capture freezes that database dependency. A chunk-only mirror is reported as skipped. Foreground self-capture additionally verifies the conversation and native trajectory IDs. The CLI can give them different values for a root chat.

When full capture fails on a busy or unfinished turn, stale step status, unverifiable external output, compaction or repeated request index, [text recovery](../../src/harnesses/antigravity/questions.ts) tries the same full mirror. It pairs an explicit user request with its last completed, nonempty planner reply without tool calls. Consecutive copies of the same indexed request collapse. Conflicting edits at one index lose that exchange. Only unambiguous, indexed pairs survive. Gaps, unknown lifecycle states and a missing full mirror still block recovery.

The list shows `Q&A only` for text pairs and `last completed turn` for a live follow-up omitted after a verified answer. An intact first question or an explicitly stopped follow-up can end the archive with a single `USER_EXPLICIT` row marked `unanswered question` in the list. A canceled request can be exactly one input beyond the indexed prefix. Unindexed answers cannot complete a pair. The `desktop-questions-and-answers/1` archive contains renumbered text rows and timestamps. Tool records, reasoning, sidecars, attachments and system data are excluded. The image notes record the omission and the original full-capture failure.

If a later step blocks capture, `cap sessions` retains the human preview and shows the reason. Skipped rows cannot be selected for capture. Nested and empty conversations remain behind `--include-internal`.

**Pending Live Host Verification — compaction and proprietary state.** `SYSTEM/CHECKPOINT` is a known possible step, but the exact replacement range and provider-visible history after compaction remain unverified. The full reader rejects the barrier. Text recovery omits the checkpoint and makes no claim about the provider’s active context. A Protobuf field number or an apparent summary string does not establish its replay semantics. Run the following in the repository, using a disposable project. The bounded probe reports schema shapes and known enumerations without printing conversation text, IDs or paths. [Probe](../../scripts/probe-antigravity.py)

```sh
python3 scripts/probe-antigravity.py --workspace "$PWD"
```

The official 2026-12-18 CLI release manifest lists 1.6.0, and the Hub changelog/download lists 2.42.0. The Linux CLI's version, empty-profile `conversations list` and `--resume` / `--conversation` help were checked. The CLI now advertises `conversations compact`; its replacement history remains unverified. Local full mirrors were inspected by shape and the native index still uses the SQLite trajectory/catalog design above. The checked source-only fixes use the DB to disambiguate completed generic receipts whose mirror is stale at RUNNING, and preserve verified media and external step output. A full live 2.42.0 Hub conversation and a live 1.6.0 model continuation were outside the recorded verification. [CLI download](https://antigravity.google/download/) · [Hub changelog](https://antigravity.google/changelog/) · [Compatibility fixtures](../../test/antigravity-codex-compat.test.ts)

## 4. Ambient context and human input

A complete `<USER_REQUEST>…</USER_REQUEST>` followed by `<ADDITIONAL_METADATA>` and optionally `<USER_SETTINGS_CHANGE>` yields the request body. An unclosed packet, unexpected suffix or inline example stays literal. Then apply the [shared ambient catalog](README.md#ambient-catalog). Pure system steps do not become user bubbles. Use the first cleaned human text for a title. `status` and `step_index` belong to trajectory state, even when the visible text is empty.

## 5. Tool calls and results

For an ambiguous generic result the [tool reader](../../src/harnesses/antigravity/tool-calls.ts) opens a private snapshot of the matching conversation database and WAL. In step format 0 the planner payload (field 20, repeated field 7) and the result metadata (field 4) contain the same serialized call descriptor. Capsule checks the planner's names and arguments against the mirror, requires distinct native IDs and matches every result in the group by descriptor, step index, status and creation time. A missing, reused or conflicting identity blocks capture. The database and its call IDs stay local.

Tool roster: `edit_file`, `find_by_name`, `grep_search`, `list_dir`, `multi_replace_file_content`, `read_file`, `replace_file_content`, `run_command`, `view_file`, `write_file`, `write_to_file`.

SDK/App `view_file(AbsolutePath)` and CLI `read_file(Path)` are distinct. `write_to_file(TargetFile,CodeContent,Overwrite)` and `write_file(Path,Content,Overwrite)` map when full overwrite semantics agree. `edit_file(Path,Target,Replacement)` replaces all literal matches. Source-specific ranges, artifact writes, daemon flags and live terminal handles keep historical provenance. The [signature checks](../../src/harnesses/antigravity/dialect.ts) specify accepted keys, range and optional flags per operation. CLI `run_command(CommandLine,toolSummary,WaitMsBeforeAsync)` differs from the SDK shape with `Cwd`. The adapter assigns `agy-step-<index>` plus an ordinal for a multi-call planner. It pairs the matching receipt once and preserves failure status separately from output. No historical command executes on import.

## 6. Reasoning, media and artifacts

The full mirror can carry `thinking`, cache/token counts and structured media references. Planner reasoning and counts remain source metadata; the portable reply comes from `content` and typed calls. Nonempty `truncated_fields` or `has_subtrajectory:true` prevents a claim of complete portable capture. Structured `media` references are admitted when they resolve to verified regular files inside the conversation artifact tree (such as `.user_uploaded/` or `.system_generated/logs/media/`), preserved in the artifact plane and projected as portable media blocks. Codex receives verified supported image bytes in native input image records; other unsupported media appears in the handoff report. The source can store `logs/media/`, generated documents and `.system_generated/steps/<idx>/output.txt`. External output is accepted only under the checked artifact rules. Preserve supported sidecars in the artifact tree. [Sidecar checks](../../src/harnesses/antigravity/artifacts.ts)

Sidecar capture rejects symlinks and special files and checks file identity again after copying. During active self-capture an artifact with no verified owning step prevents truncation. A compact preview or unrelated output file cannot substitute for the full result. An external reference must name the expected step-owned output. A `GENERIC` receipt can also inline the entire file after one creation and completion timestamp header. Capsule checks the remaining byte length and SHA-256 against that step's file, preserving any second header inside the file.

## 7. Skills, instructions and subagents

`cap setup` writes `~/.gemini/config/skills/cap/SKILL.md`. A new chat or CLI `/skills reload` loads it. The current official skills reference confirms that this shared global location takes precedence over the cross-tool global skills directory. [Skill locations](https://antigravity.google/docs/skills) Inbound `--attach` places eligible skill directories and rules under `.agents/skills/` and `.agents/rules/` in the chosen project. It stages an `always_on` rule containing up to six recent authored excerpts, bounded to 1,200 UTF-16 code units each before the ellipsis. Project resources take priority over separately captured user resources. A full foreign chat, source system instructions and child jobs do not become native Antigravity turns. [Setup](../../src/harnesses/antigravity/integration.ts) · [Receiver experiment](../../benchmark/capabilities/antigravity-workspace-attach.json)

## 8. Mapping to and from the Capsule image

| Native state | Source → image | Image → destination |
| --- | --- | --- |
| Closed authored turns | Mirror → ordered portable text | Four native receiver probes sent a continuation and ran a file tool |
| Paired planner and tool steps | Effective call IDs, original mirror and admissible artifact bytes | Supported native operations or explicit historical record |
| Private trajectory DB, index, child state | Mirror-backed image does not include a reusable host DB | Native foreign-history insertion and workspace reassignment have no verified contract |
| Captured rules, skills, authored excerpt | Addressed resources and view | Antigravity receives project files for a new conversation |

A separate **closed-profile backup control** listed and resumed a native conversation with an empty receiver profile. Its model saw both original turns; the index retained the source workspace URI. The SDK's foreign-step seeding control produced zero occurrences of its marker in two provider requests. [Experiments and platform evidence](../reports/antigravity-migration.md)

## 9. Version evolution

| Harness Version | Schema change observed | Capsule handling |
| --- | --- | --- |
| SDK `0.1.24` | Full mirror appends parallel typed receipts out of logical order | Sort by `step_index`, require unambiguous pairing |
| CLI `1.5.20` | Distinct conversation/trajectory IDs, CLI tool schemas and optional settings packet | Validate root identity, caller and human envelope on macOS and Linux |
| Desktop schema inventory | Indexed SQLite/WAL and Protobuf trajectory with full JSONL mirror | Read supported mirrors. Passive foreign-history writer and checkpoint replay are Pending Live Host Verification |
| CLI `1.6.0` / Hub `2.42.0` | CLI version, list and resume options confirmed; Hub release listing and local mirror shapes checked | Keep source-only full-mirror compatibility, verify stale receipts in the native DB and bound media to verified artifacts |
