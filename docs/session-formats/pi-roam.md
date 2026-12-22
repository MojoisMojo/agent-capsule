# Pi Roam

| Field | Value |
| --- | --- |
| Analyzed Harness Version | 1.11.0 · d9f5a45 · Chord 4 |
| Spec Revision | 1.0.0 |
| Last Verified Date | 2026-12-22 |
| Verification Status | Partial / Preview |
| Capsule Adapter Entrypoints | [Discovery and capture](../../src/harnesses/pi-roam/adapter.ts), [Chord](../../src/harnesses/pi-roam/chord.ts), [Durable](../../src/harnesses/pi-roam/durable.ts), [archive](../../src/harnesses/pi-roam/archive.ts) |

## 1. Scope

This reader exports the active text of a stationary main conversation. Classic Pi JSONL v3 has a [separate adapter](pi.md). Pi Roam has no Capsule installer or receiver. Capture reads local storage without launching Roam or invoking its plugins.

## 2. Record example

A worker entry stores this JSON in its record column. The first part identifies the sender. Only the authored second part travels.

```json
{"id":14,"conversationId":10,"kind":"pi.harness.input","data":{"author":{"kind":"person","person":"example","name":"Reader"}},"model":[{"role":"user","content":[{"type":"text","text":"Sender"},{"type":"text","text":"Which tests passed?"}]}]}
```

## 3. Discovery

Linux searches `$XDG_DATA_HOME/pi/pis`, defaulting to `~/.local/share/pi/pis`. macOS searches `~/Library/Application Support/Pi/pis`. Set `CAPSULE_PI_ROAM_HOME` to a single instance or the directory of named instances. An explicit worker path is also accepted.

```sh
cap sessions pi-roam
cap save 1 -c text -t draft -o draft.capsule
cap export draft -o copy.capsule
cap load draft --to codex
cap save --harness pi-roam --session ./example/workers/sample/store.sqlite -t example
```

The unscoped Roam list includes remote sessions. Use `--dir` to restrict it to verified local projects. The displayed identity combines session, instance and decimal main conversation key. Number selection also pins the worker path and revision.

## 4. Storage and consistency

[Roam session tables](https://github.com/earendil-works/pi/blob/d9f5a45b395f596a66cda82b8e61e053978149e6/apps/roam/plugins/sessions/tables.ts) live in `server/store.sqlite`. [Durable tables](https://github.com/earendil-works/pi/blob/d9f5a45b395f596a66cda82b8e61e053978149e6/packages/durable/src/storage/store/tables.ts) live in `workers/<session-id>/store.sqlite`. The reader checks the Chord schema, metadata, declaration fingerprints, physical columns and row versions. Tasks and submissions use v2 plain text indexes. Other selected tables use v1.

Each store gets a separate read-only transaction with query-only enabled and trusted schema disabled. An existing WAL must have its shared memory file. A closed store without a WAL uses an immutable read with file and sidecar checks. The server report is rechecked around the worker snapshot and the selection is verified again before publication. The two databases have no common atomic snapshot.

## 5. Completion

The server must report idle with no busy, pending, active or scheduled work. Main must be present and unarchived. The observed location must agree with the session default or conversation override. The worker must have terminal tasks, settled submissions and matching entry identities. Idle live v4 and inbox v1 documents must have current base checkpoints. Pending deltas, unknown versions, stale selections and incomplete tool rounds block capture. No task, approval or queued request is replayed.

## 6. Active context

The [Durable context algorithm](https://github.com/earendil-works/pi/blob/d9f5a45b395f596a66cda82b8e61e053978149e6/packages/durable/src/harness/context.ts) uses inclusive fork points. The latest marker sets the lower bound. The latest edit per target in that range wins, even on an earlier marker. The selected marker comes first, followed by retained non-marker entries. A reset discards earlier history. A compaction carries its summary as context. Earlier entries outside the retained range never reach receivers. Unknown model-bearing kinds and unsupported inputs fail closed. The reader bounds ancestry to 256 segments and selected history to 100,000 entries and 128 MiB, with a 64 MiB record limit.

## 7. Tools and media

Tool roster: None in the exported stream.

The reader checks call and result pairing. Local read, write and edit paths can select project files for `-w used`. The text archive omits arguments, results, thinking, system blocks, sender metadata, shared chat digests, mention expansions and credentials stored by plugins. Images are omitted with a note. Media-only inputs block capture.

## 8. Workspace and handoff

Only a verified physical folder on the live This device machine is eligible for workspace capture. A machine's display name cannot establish locality. Remote or unavailable locations produce a history-only receipt with `-w none -s none`. Includes and workspace overrides cannot collect a local namesake.

The versioned text stream contains a header and user or assistant text blocks. Admission compares those blocks and the summary position with the receiver view. Use `--to pi`, `--to codex`, `--to claude` or `--to dsh`. Higher chat depths are unavailable.

## 9. Verification

[Synthetic Chord fixtures](../../test/pi-roam-fixture.ts) cover WAL, schema drift, task and submission state, forks, reset, compaction and machine selection. The [CLI tests](../../test/pi-roam.test.ts) cover archive transport and receiver output. A separate Node CLI smoke test read a synthetic worker written by Durable StoreStorage and a synthetic server built from the Chord reset definitions at d9f5a45. Live Roam server operation and model continuation remain unverified.
