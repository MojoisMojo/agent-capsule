# Pi Roam

| Field | Value |
| --- | --- |
| Analyzed Harness Version | 1.11.0 · d9f5a45 · Chord 4 |
| Spec Revision | 1.2.0 |
| Last Verified Date | 2026-12-28 |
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

Archiving a session in the web app stamps its agent Thing with `archivedAt` even when the main conversation's `archived` field stays zero. Capture checks the agent on both sides of the Worker read. The next explicit History scan retires the archived family from search. Restoring the session and refreshing makes the same History ID available again.

## 6. Active context

The [Durable context algorithm](https://github.com/earendil-works/pi/blob/d9f5a45b395f596a66cda82b8e61e053978149e6/packages/durable/src/harness/context.ts) uses inclusive fork points. The latest marker sets the lower bound. The latest edit per target in that range wins, even on an earlier marker. The selected marker comes first, followed by retained non-marker entries. A reset discards earlier history. A compaction carries its summary as context. Earlier entries outside the retained range never reach receivers. Unknown model-bearing kinds and unsupported inputs fail closed. The reader bounds ancestry to 256 segments and selected history to 100,000 entries and 128 MiB, with a 64 MiB record limit.

## 7. Tools and media

Tool roster: None in the exported stream.

The reader checks call and result pairing. Local read, write and edit paths can select project files for `-w used`. The text archive omits arguments, results, thinking, system blocks, sender metadata, shared chat digests, mention expansions and credentials stored by plugins. Images are omitted with a note. Media-only inputs block capture.

## 8. Workspace and handoff

Only a verified physical folder on the live This device machine is eligible for workspace capture. A machine's display name cannot establish locality. Remote or unavailable locations produce a history-only receipt with `-w none -s none`. Includes and workspace overrides cannot collect a local namesake.

Use `cap sessions pi-roam` to select a conversation for handoff. Automatic `cap recall` collection skips Roam stores.

The versioned text stream contains a header and user or assistant text blocks. Admission compares those blocks and the summary position with the receiver view. Use `--to pi`, `--to codex`, `--to claude` or `--to dsh`. Higher chat depths are unavailable.

### Local History

The local History index uses the Roam sidebar name for the main conversation. If the name is missing or still shows a Capsule recovery key, History uses the first visible user prompt after resets and edits. The title is display metadata for history lookup and the Recap session guide. It stays out of the scan manifest, message text and annual counts.

Select a named instance with `CAPSULE_PI_ROAM_INSTANCE` or set `CAPSULE_PI_ROAM_HOME` for a custom data directory. Replace the IDs below with the History IDs returned by the previous commands.

```sh
cap recall --local --harness pi-roam
cap history --harness pi-roam
cap history --branches MAIN_ID
cap history "phrase" --branches MAIN_ID
cap history --session BRANCH_ID
```

For one local snapshot spanning multiple clients, run `cap recall --local --harness pi,pi-roam,codex --json`. Named local office clients can join the same scan. The receipt's `directory` contains one History v1 manifest and its session files. Only the current scan contributes to the manifest. Previous results marked `retained` in search stay outside it. An unavailable Roam worker can leave the scan partial while the other selected clients refresh.

Shared conversations can have several human authors. The offline reader preserves the user and assistant roles without identifying the account holder. When Roam text is searchable, the receipt and manifest include an attribution warning. Review the selected source before using the snapshot for a personal Recap.

The explicit scan reads the original server and Worker stores without starting a plugin, creating a conversation or submitting anything. It stores plaintext in Capsule History. The main path includes authored text still present before compaction, back to the latest reset. Each retained turn appears once. The last edit to each target wins even if a later compaction dropped the edit from model context. An explicit omission can leave a question without a reply. Summaries, tools, tasks, media, thinking and sender metadata stay out. An image-only input marks the history as partial and its completed text reply remains searchable. Registration times on Capsule imports do not count toward annual totals.

Only idle, unarchived, non-subagent conversations from the same agent are candidates. A fork must share the Durable root, have a verified parent chain and pass the Worker checks in the same snapshot. A registered ancestor with an independent continuation can also qualify. A branch that predates the main reset or would reveal an older copy of an edited turn cannot restore that text. Default searches and annual totals exclude alternate paths. Use `--include-internal --harness pi-roam` to find them across sessions.

Roam 1.11 can report an ownerless fork with `forked=0`. The reader checks its Durable ancestry and requires a current server row for every alternate it publishes. The main History ID follows the worker within one instance. If the newly selected conversation is busy, search keeps the last readable main and its branches marked as retained until a successful refresh. Switching the main conversation can remove the previous one from the server report. In that case `--branches` cannot recover the old continuation from the Worker alone.

When all main messages are omitted but an eligible branch remains, the main keeps its History ID with zero messages. `--session MAIN_ID` returns no text. `--branches MAIN_ID` lists the surviving branches and `--include-internal` shows their `mainId`. Neither the empty parent nor the branches contribute to annual totals. Once the final branch retires, the empty parent retires with it.

The scanner checks up to 256 alternate candidates per main. Alternate paths share an additional budget of 100,000 entries and 128 MiB, including shared prefixes. Incomplete or invalid paths are skipped and reported as gaps. A busy or changed main can keep its last successful result marked as a previous scan. Other instances are unchanged. Retirement removes search entries. Older plaintext files can remain in the local History directory.

Default scans, `--harness all`, SSH and History exports skip Roam. The independent History projection never feeds native handoff. Receivers still get the active text and any current context summary described above. [History tests](../../test/pi-roam-history.test.ts) and [cross-client migration tests](../../test/pi-roam.test.ts) exercise both paths using the same stores.

### Personal Recap from Pi Roam

Use the same local Roam instance for both commands. Listing speakers reads
visible main inputs without saving a History index. It reports a display
name when available, counts and an instance-specific ID. People can share
a display name. The ID comes from the canonical instance and the exact
`author.person` value. Neither the name nor the ID verifies account ownership
or current membership.

```sh
cap recall --local --harness pi-roam --list-authors --json
cap recall --local --harness pi-roam --author <id> --json
```

Choose your ID explicitly, even if only one person appears. Check the receipt
status, skipped sessions and unattributed inputs. A single listed speaker
does not establish who wrote the remaining messages. If collection fails,
stop and check the source. Never substitute the default mixed History.

From the Recap skill directory, use the receipt's `directory` as `<history>`
and a new private directory for `<work>`. Adjust the year and time zone.

```sh
node scripts/history.mjs "<history>" --source local --harness pi-roam --year 2026 --zone Asia/Shanghai --prepare "<work>"
```

Review the coverage, then follow the Recap skill to write the drafts in
`<work>`. Assemble with the same History directory used for preparation.

```sh
node scripts/assemble.mjs "<work>" "<history>"
```

Only original visible main-path user text with a matching person ID is
eligible. The session guide uses the selected speaker's first visible prompt
for its title. Shared sidebar names stay out of this index.
Copies, replacements, alternate paths, assistant replies and
automated inputs are excluded. Undated messages remain searchable but do
not contribute to annual totals. Busy or unreadable workers are skipped.
Unknown IDs fail without collecting an unfiltered History. The flags cannot
be combined with other clients, remote collection or export.

Each selection writes a fresh plaintext `$CAPSULE_HOME/pi-roam-*/history`.
The normal index is untouched. Use only conversations you have permission
to process. Keep reports and working directories separate, review them
before sharing and remove each dedicated snapshot when no longer needed.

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

An isolated Windows run with Pi Roam 1.11.0, Node 26.15.1 and synthetic text verified that History found authored turns after a native `/compact`. The handoff retained its active context and summary. Archiving and restoring the workspace removed and reinstated the History result. After two main switches, only the current server-listed path was visible. Fixtures cover concurrently listed alternatives.

[Synthetic Chord fixtures](../../test/pi-roam-fixture.ts) cover WAL, schema drift, task and submission state, forks, reset, compaction and machine selection. [CLI tests](../../test/pi-roam.test.ts) cover setup, doctor, archive transport and receiver output. [Inbox tests](../../test/pi-roam-plugin.test.ts) cover retries and invalid destinations. The [page tests](../../integrations/pi-roam/test/commands.tsx) exercise all five commands with the official page test host.

An isolated Linux smoke test used Roam 1.11.0 and Node 26.15.1 with synthetic history. It covered plugin installation, offline consumption on startup, online registration, restart, lost receipt recovery and recapture. Imported sessions were idle with zero tasks and zero submissions. A separate isolated run opened the imported conversation in the Roam web client, selected a local model, sent a follow-up through the composer and verified recall of a synthetic code. Capsule then captured the updated conversation and restored both turns to Pi.
