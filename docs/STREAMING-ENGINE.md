# Streaming Capture Engine & Store Recovery

Agent Capsule is built so multi-gigabyte workspaces and thousand-turn transcripts don’t blow up process memory: files stream through 64 KiB descriptor reads into deterministic content-defined chunks (CDC), and session workers stream native records through private disk spools rather than materializing giant JSON strings in RAM.

## File Capture & Sanitization Pipeline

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

- **Concurrent-modification guard.** Capture checks device, inode, byte length, `mtime`, and `ctime` on both the open file descriptor and pathname across passes—if a file is modified mid-read or swapped on disk, reference publication aborts cleanly.
- **UTF-8 & binary fidelity.** Binary files pass through untouched. Text detection uses a fatal incremental UTF-8 decoder that preserves multibyte sequences and BOMs across buffer boundaries.
- **Streaming credential redaction.** Text streams pass through a 512-byte sliding lookahead window so split tokens never slip across chunk edges. Once an API key, Bearer token, PEM block, or sensitive JSON field is matched (decoding JSON escapes for matching while leaving non-sensitive escapes untouched), its body is discarded incrementally regardless of length. Unterminated private-key blocks—even split across JSONL lines—abort capture outright, as do credential prefixes exceeding the lookahead budget or Git config lines over 64 KiB.
- **Bounded-memory Gear CDC.** Chunk boundaries use a fixed Gear table (`256 KiB` min, `1 MiB` target, `4 MiB` max) backed by a single reusable `4 MiB` buffer. Legacy fixed-size v1 chunk arrays share the exact same restore path: every chunk’s SHA-256 is verified via bounded reads into a staging file before an atomic rename, and `sync` streams missing objects without loading whole files into memory.

## Session Spool & Cross-Harness Pipeline

Session workers communicate with the CLI over a bounded `1 MiB` stdout descriptor while streaming native log segments and projected messages through private JSONL spool files on disk; the parent process writes CAS objects incrementally and cleans up the spool as soon as it finishes.

- **Adapter fidelity.** Pi sessions index branches, context edits, and compactions in SQLite and project active context through the pinned upstream projector. DSH sessions run through the released v4 codec and `SurfaceManager`. Regression tests verify these projections directly against live runtimes and run real follow-up tool calls after restore.
- **Memory bounds.** Disk captures accept individual records and accumulated header/model state up to `64 MiB`, keeping peak payload memory proportional to the single largest record rather than total transcript length (legacy v1 restores still accept older oversized records). The CLI always streams via disk spools, and in-process native plugins iterate over SDK record views directly without cloning a second serialized copy of the history. In-memory convenience exports (`captureSession`, `saveCapture`, `convertSession`) remain available for programmatic callers.
- **Streaming dialect translation.** `view.json` restores, explicit `--view` imports, and cross-harness conversions (`Pi ↔ DSH`, Codex, Claude Code) process one message or event at a time. Built-in tool translation runs inside the same streaming pass—tracking call IDs, translating argument/result pairs, folding active `Todo` state, and emitting closed native lifecycles while archiving the sanitized original log in `source-native.jsonl` and recording every adaptation in `recovery.json`. JSON key ordering is preserved throughout ([built-in tool dialects](BUILTIN-TOOL-DIALECTS.md)).
- **Host SDK boundaries.** Inside `/cap` plugin commands, Pi’s `SessionManager` and DSH’s event/surface arrays already live in host memory (and DSH’s `Agent` constructor expects an event array). Capsule streams directly from and into those boundaries without duplicating history. When a newly imported DSH session has no prior request header yet, Capsule resolves target tools, system prompt, and model route via public SDK APIs to write a closed local checkpoint with zero LLM calls—so `/cap save` works immediately after import ([native coding probes](../benchmark/native-coding/README.md)).
- **Git snapshot plane.** Repository metadata and `.git/objects/pack/*.pack` files stream through the same 64 KiB descriptor reads and Gear CDC pipeline in a separate Git plane, verified after restore against `HEAD`, staged/worktree diffs, and `git fsck`.

## Workspace Preflight & Store Operations

Workspace rules in `.capsuleignore` and `.capsule-policy.json` (`keep`, `rebuild`, `reference`, `omit`) record rule provenance and logical/physical byte counts per entry; see [workspace policy](WORKSPACE-POLICY.md).

```sh
cap plan --workspace /path/to/project
cap plan --workspace /path/to/project --estimate-cas --store /path/to/images
cap rebuild --recovery /path/to/restored/recovery.json --sandbox
cap store fsck --store /path/to/images
cap store unlock saved-name --store /path/to/images
```

`/cap plan` (available in both the CLI and native chat plugins) scans filesystem metadata in milliseconds; adding `--estimate-cas` runs files through sanitization and Gear CDC against a target store to estimate net-new workspace and resource object bytes without writing anything to disk.

## Lock Recovery & `store fsck`

Ref updates and `store unlock` coordinate through a SQLite transaction guard paired with an inspectable lock record containing the writer’s PID, process start identity, and timestamp:
- Live writers are never evicted.
- Stale locks left behind by crashed processes (`SIGKILL` releases the SQLite guard while leaving the diagnostic lock record) are flagged as stale and can be cleared with `cap store unlock`. Legacy locks without process identity require `--force-unknown`.
- `cap store fsck` walks every named ref’s reachable graph, verifies stored SHA-256 digests, and reports unreachable objects, active/stale locks, or interrupted ref tempfiles.

## Running the Verification Suite

```sh
bun run check
CAPSULE_PI_RUNTIME=/path/to/pi \
CAPSULE_DSH_RUNTIME=/path/to/deepseek-harness \
bun run test
bun benchmark/capabilities/check.ts
```

`bun run test` executes unit and integration suites inside `srt`, launching trusted benchmark/rebuild coordinators outside the inner sandbox so each generated test case or rebuild still runs inside its own isolated `srt` boundary. Measured scale profiles and source hashes are tracked in the [capability matrix](MIGRATION-MATRIX.md).
