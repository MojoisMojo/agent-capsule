# Pi Roam

| Field | Value |
| --- | --- |
| Analyzed Harness Version | 1.11.0 · d9f5a45 · Chord 4 |
| Spec Revision | 1.1.0 |
| Last Verified Date | 2026-12-22 |
| Verification Status | Partial / Preview |
| Capsule Adapter Entrypoints | [Discovery and capture](../../src/harnesses/pi-roam/adapter.ts), [Chord](../../src/harnesses/pi-roam/chord.ts), [Durable](../../src/harnesses/pi-roam/durable.ts), [archive](../../src/harnesses/pi-roam/archive.ts), [receiver](../../src/harnesses/pi-roam/receiver.ts), [plugin](../../integrations/pi-roam/plugin.json) |

## 1. Scope

This adapter exports the active text of a stationary main conversation. Capture reads local storage without launching Roam or invoking its plugins. Imports use the Agent Capsule plugin to create a private session on This device. Classic Pi JSONL v3 has a [separate adapter](pi.md).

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

Use `cap sessions pi-roam` to select a conversation for handoff. Automatic `cap recall` collection skips Roam stores.

The versioned text stream contains a header and user or assistant text blocks. Admission compares those blocks and the summary position with the receiver view. Use `--to pi`, `--to codex`, `--to claude` or `--to dsh`. Higher chat depths are unavailable.

### Setup and commands

Pi Roam 1.11.0 requires Node.js 26.15.1 or newer. For a named Pi, select its name for setup and load. In the example below, replace `work` with your Pi name and use a fresh destination directory.

```sh
export CAPSULE_PI_ROAM_INSTANCE=work
cap setup --pi-roam
pi-roam apply --pi work
cap doctor
cap load draft.capsule --to pi-roam --into ./restored-project
```

If the server is stopped, start it when ready instead of running apply. With no explicit selection, Capsule uses the sole discovered instance or the Pi named `default`. Multiple instances without a default require a selection. For a Pi started with `--dir`, point `CAPSULE_PI_ROAM_HOME` at that directory and omit the name. Keep the same selection for setup, doctor and load.

Named instances load the plugin under `$XDG_CONFIG_HOME/pi/server/<name>/plugins` on Linux (default `~/.config/pi/server/<name>/plugins`) or `~/.config/pi/server/<name>/plugins` on macOS. A custom Pi uses its own `plugins` folder. Setup also installs the local Capsule launcher and protects independently edited files. Doctor's `integrations.piRoamPlugin` checks installed files and the launcher. Apply or restart to activate a changed plugin.

Roam reads the [cap Skill](../../skills/pi-roam/SKILL.md) from `~/.config/pi/skills/cap/SKILL.md` on the machine where the conversation works. This path is independent of the selected server instance and its plugin directory. With home skills enabled, mention `@cap` and ask to list completed conversations. For a remote working machine, use the server's command palette to access its local sessions. Check `integrations.piRoamSkill` separately from the plugin in `cap doctor --json`.

Open the command palette and search for Capsule. These owner actions call the local CLI directly and consume no model tokens.

| Command | Input and result |
| --- | --- |
| Sessions | Lists main conversation IDs and previews for this instance |
| Save | Takes a full ID from Sessions and saves a text image |
| Inspect | Shows details for a local Capsule name or image ID |
| Export | Writes a new archive under the Capsule home's `exports` directory |
| Load | Opens a local name or image ID under `~/Capsule Projects`. The same image and Pi reuse the existing project and registration. |

### Registration and recovery

The CLI materializes the project first. Use `--here` to bind an existing project. The [inbox](../../integrations/pi-roam/inbox.ts) atomically publishes a private request under `~/.capsule/pi-roam-inbox/` (or the selected Capsule home), scoped to the canonical instance directory. A key binds the image, instance, physical project path, filesystem identity and text. Repeating the same load with `--here` reuses that registration. A different project gets a separate session. `--isolated-state` produces a local text file only.

The [server](../../integrations/pi-roam/server.ts) consumes the queue on startup and while live. It resolves the actual This device machine, creates a private workspace through Roam and records the allocated session ID before contacting the [worker](../../integrations/pi-roam/worker.ts). The worker accepts only the server principal. It checks the root main, folder identity, location, empty history, activity, task state and pending input. A single Durable `conversation.commit` appends a display-only import key, an optional summary reset and fresh user and assistant text entries. The input is bounded to 10,000 rows and 8 MiB of text and must end with an answer. The plugin never submits a prompt or imports executable calls, approvals, provider state, credentials or earlier tasks. Roam owns both stores and all sequence allocation.

| Receipt | Meaning |
| --- | --- |
| `queued` | The server is offline or has yet to acknowledge the request. The import key identifies the request. Check the JSON file at `registrationReceipt` after the plugin starts. |
| `registered` | The receipt contains the real Roam session ID. Open the session and send a message when ready. |
| `failed` | Check the error and the destination. A retry after worker failure uses the original allocation. |

The import marker makes a lost worker reply safe to retry. If the server stops after requesting a session but before recording its ID, Capsule cannot tell whether Roam created it. It blocks automatic reallocation. Check the instance for a session titled `Capsule` followed by the first 12 characters of the import key before choosing a new destination.

## 9. Verification

[Synthetic Chord fixtures](../../test/pi-roam-fixture.ts) cover WAL, schema drift, task and submission state, forks, reset, compaction and machine selection. [CLI tests](../../test/pi-roam.test.ts) cover setup, doctor, archive transport and receiver output. [Inbox tests](../../test/pi-roam-plugin.test.ts) cover retries and invalid destinations. The [page tests](../../integrations/pi-roam/test/commands.tsx) exercise all five commands with the official page test host.

An isolated Linux smoke test used Roam 1.11.0 and Node 26.15.1 with synthetic history. It covered plugin installation, offline consumption on startup, online registration, restart, lost receipt recovery and recapture. Imported sessions were idle with zero tasks and zero submissions. A separate isolated run opened the imported conversation in the Roam web client, selected a local model, sent a follow-up through the composer and verified recall of a synthetic code. Capsule then captured the updated conversation and restored both turns to Pi.
