# Streaming images and workspace recovery

Agent Go captures file payloads through 64KiB descriptor reads and deterministic content-defined chunks. Session workers write private disk spools and return a small descriptor. Image format v1 keeps its ordered chunk and message object IDs.

## File pipeline

```mermaid
flowchart LR
  F[Source descriptor] --> U[Incremental UTF-8 classification]
  U --> S[Text sanitizer]
  S --> C[Gear CDC]
  C --> O[SHA-256 CAS objects]
  O --> V[Streaming verification]
  V --> T[Staging file]
  T --> R[Atomic publication]
```

Capture compares descriptor and pathname device, inode, size, mtime and ctime across passes. Concurrent writes and pathname replacement prevent publication of the image reference. Binary files retain their bytes. Text classification uses a fatal incremental UTF-8 decoder and preserves multibyte sequences and BOMs.

The sanitizer retains a 512-unit overlap for incomplete credential prefixes. Once recognized, credential bodies are discarded incrementally. API keys, Bearer tokens and PEM bodies can exceed the overlap. JSON escapes are decoded for matching, unchanged escapes retain their representation, and sensitive field values are removed lexically. Unterminated private keys fail capture, including markers split across JSON fields or JSONL records. Credential prefixes exceeding the lookahead budget and Git configuration lines exceeding 64KiB produce explicit errors.

Gear CDC uses a fixed table, 256KiB minimum, 1MiB target and 4MiB maximum. One reusable 4MiB buffer supplies borrowed chunks, which the store consumes before advancing. Existing fixed-size v1 chunk arrays use the same restore path. Restore verifies each SHA-256 with bounded reads and writes a staging file before rename. Sync copies missing objects through bounded reads, including legacy large objects.

## Session pipeline

The worker returns spool paths, harness metadata and a source stamp. Standard output is limited to a 1MiB descriptor response. Native records and derived messages travel through private JSONL files. The parent writes CAS segments and message objects incrementally, then removes the spool.

Pi uses a SQLite record index for branches, context edits and compaction contributions, with the pinned upstream entry projector and message conversion. DSH uses its released v4 codec and SurfaceManager. Historical validator data uses disk-backed lookups. Regression checks compare these projections with installed runtimes and exercise actual tools after recovery.

New disk captures admit individual records and accumulated header/model state up to 64MiB. Payload memory scales with the largest admitted record, current effective prompt/tool state and fixed buffers. V1 object-ID arrays and native relationship coordinates scale with record count. Legacy v1 recovery accepts older larger records and allocates their current parsed record. Compatibility APIs `captureSession`, `saveCapture` and `convertSession` retain their in-memory representations. CLI capture uses spools, and native plugins pass record iterables without creating one serialized history string.

`view.json` recovery and Pi ↔ DSH conversion write one message/event at a time. Explicit `--view` files use a per-value parser and message spool. DSH native activation supplies the event array required by the installed harness API.

Cross-harness built-in tool rewriting runs in that same spool pipeline. It retains unresolved call correspondence, rewrites each argument/result pair, folds the selected branch's Todo state and emits closed target lifecycles. The sanitized original native log remains in `source-native.jsonl`; `recovery.json` carries per-action changes and the handoff. Existing JSON property order is retained. [Dialect contracts](BUILTIN-TOOL-DIALECTS.md)

The native `/go` boundary includes SDK-owned memory: Pi retains SessionManager entries and materialized effective-context arrays; DSH retains immutable events and surface indexes and accepts an event array when creating an Agent. Agent Go reuses those snapshots and streams record bodies into CAS rather than serializing or cloning another complete history. On a newly imported DSH session without a request header, public model preparation and prompt/tool assembly establish a closed local checkpoint without inference. The imported conversation can be saved immediately. [Installed-command and combined coding probes](../benchmark/native-coding/README.md)

Git metadata and object files use the separate Git snapshot plane. Large `.git/objects/pack/*.pack` files pass through the same 64KiB descriptor reads and Gear CDC as workspace file payloads. The pack probe separately checks Git HEAD, staged/worktree differences and `git fsck` after recovery.

## Workspace decisions

Workspace `.agentgoignore` and `.agentgo-policy.json` define `keep`, `rebuild`, `reference` and `omit`. Each manifest entry records rule provenance, reason and allocation. Resources retain their own selection rules. Inaccessible omitted subtrees carry `allocationIncomplete`, and their byte totals cover the measured portion. Git state uses a separate snapshot plane, with explicit `.git` omission available. [Policy configuration](WORKSPACE-POLICY.md)

```sh
agent-go plan --workspace /path/to/project
agent-go plan --workspace /path/to/project --estimate-cas --store /path/to/images
agent-go rebuild --recovery /path/to/restored/recovery.json --sandbox
agent-go store fsck --store /path/to/images
agent-go store unlock saved-name --store /path/to/images
```

Both native integrations expose `/go plan --estimate-cas`. Default preflight reads metadata and reports logical versus physical bytes. The optional scan uses the capture sanitation/CDC path against the target store and writes zero objects. Its estimate covers new workspace/resource file and tree objects. Session, Git and image/policy metadata have separately stated scope.

Rebuild contracts retain input fingerprints, argv and expected outputs. Load writes the contract. Explicit rebuild establishes srt with declared write paths, denied network and a credential-free environment, verifies inputs before and after execution, then checks output hashes and sizes.

## Store recovery

Reference publication and unlock share a SQLite transaction guard. Owner records contain PID, process start identity and creation time. Active owners remain protected. Dead owners are reported as stale and can be removed explicitly. Unknown legacy owners require `--force-unknown`. SIGKILL releases the SQLite guard while retaining the inspectable lock record.

`store fsck` verifies referenced graphs and stored hashes, and reports unreachable immutable objects, lock owners and interrupted reference temporary files. The fresh pressure stores require valid graphs, zero locks and zero unreachable objects.

## Reproduction

```sh
bun run check
AGENT_GO_PI_RUNTIME=/path/to/pi \
AGENT_GO_DSH_RUNTIME=/path/to/deepseek-harness \
bun run test
bun benchmark/capabilities/check.ts
```

The test entrypoint runs ordinary regressions in srt and launches trusted computation/rebuild coordinators separately. Each generated computation and rebuild establishes its own srt process. Native package runners also execute inside srt. Measured scale profiles and source hashes are maintained in capability evidence. [Capability matrix](MIGRATION-MATRIX.md)
