# Claude Code checkpoints and the next Messages request

This compatibility study used a pinned Claude build. Full Claude Code support is planned. Agent Capsule can capture a completed Claude Code 2.1.332 session and restore it into a fresh project and Claude configuration directory. The receiver can open the returned session UUID with the official CLI. The measured case started with a native Read, terminated the process, and continued with a native Write. Capture and restore made zero provider requests.

## Reopening a checkpoint

From the project containing a completed Claude session, run:

```sh
cap sessions --harness claude
cap save -t checkpoint --harness claude
cap load checkpoint --to claude --into ../continued
```

The load receipt contains the workspace, transcript, Claude configuration directory, session UUID and a shell-quoted resume command. Run it in the receiving environment to continue. The configuration directory is private to the recovery. The pinned CLI resolved the transcript without copying the source installation identity or account settings.

## What the official program persisted

The launcher archive SHA-256 was `8d8ac8379d14f7de86bff9c3a687d70c3f3487f734e7cda66f563da1fd176d36`. The macOS x64 platform archive was `c4ca1282b0d7bf9cc550268e37fa5d4c2bd19e39c61715cc7466eb5c41d5015a`. The actual executable was `3ceb285194091d45b150561ac5d58ab5a58cddcdc6d086f883039a652c037cfa`. The binary reported version 2.1.332. The benchmark used a fresh configuration, a synthetic repository, an OS sandbox, and a loopback Messages SSE endpoint.

The lookup path was `projects/<project-key>/<session-uuid>.jsonl` inside the Claude configuration directory. The project key replaces non-ASCII-alphanumeric UTF-16 code units with hyphens. For keys longer than 200 characters the program appends a base-36 checksum of the original path to the first 200 characters. Agent Capsule also checks the transcript's own cwd when discovering sessions. The official receiver resumed from a long-key bucket in the cross-directory experiment.

A two-turn native control contained 44 rows. Some rows carry the message chain, others describe what went over the network.

| Record | Persistence contract observed in this release |
|---|---|
| user, assistant, attachment | UUID, parent UUID, cwd and sidechain identity locate the native record. User rows may carry tool results. An assistant response containing thinking and tool use produced separate rows with the same provider message ID and successive block indices. |
| api-request-shape | The ordered system and tool arrays share a content hash. Hashing sorted object keys preserves the order of array entries. |
| api-request-blob | A content hash identifies an effective wire message. The native log can derive other wire messages from grouped assistant rows without a separate blob. |
| api-request | A shape hash, parameters, retained prefix length, base request ID and tail of message hashes describe the prompt. Cache-control locations are stored separately. A request digest verifies the assembled body. |
| last-prompt, queue and usage records | These have session-level roles. A leaf in intermediate last-prompt bookkeeping can be followed by additional attachment or assistant rows. A pending user turn or open tool invocation must be resolved before capture. |

The checkpoint reader checks parent references and selects the latest completed main-chain response. Its request reference identifies the effective prefix. The reader reconstructs that request one message at a time, then adds the final response to the portable view. A temporary SQLite index stores message bodies, branch references and request suffixes. Native rows are retained separately for same-host continuation. During capture and load the archive transducer verifies the source content hashes, rebuilds the mapped references and recomputes request digests. Corrupt references abort the operation. The work to verify many archived requests depends on the total length of their visible prefixes.

## Project instructions and tool availability

In a separate fresh project, the first outgoing request included markers from the root `CLAUDE.md` and `CLAUDE.local.md`. The first Read targeted a subdirectory. Its own `CLAUDE.md` marker appeared in the following request and survived resume. The initial request also contained the description of a project skill in `.claude/skills/` and the name of a project command in `.claude/commands/`. The body markers of these two resources remained absent throughout this read/write trajectory. Listing a skill and invoking it are different observations.

With the default tools option and the tested permission profile, the initial wire declaration list contained Agent, Bash, Edit, ListAgents, Read, ReportFindings, ScheduleWakeup, Skill, ToolSearch, Workflow, DeferredToolPlaceholder and Write. The roster can change with tool discovery and configuration. The separate equivalence experiment restricted both processes to Read and Write so the compared tool schemas were identical. A full tool list and an invocation trace answer different questions.

## Paired native continuation

One completed source checkpoint was resumed twice with the same next user message. One process continued in place. The other ran in the workspace and configuration produced by Agent Capsule. Both issued real HTTP requests to a scripted provider. Both executed the native Write and sent its result back. The restored file SHA-256 was `687f0dd10bd0e6a50773b3a5d5e2015eb27780b9fd5a1996b795a97b8d7cb54b`.

| Observation | Result |
|---|---|
| Provider request counts | Source 2, migration 0, in-place continuation 2, relocated continuation 2. External inference calls 0. |
| First request on continuation | Five messages per branch. After replacing the declared workspace and profile roots, model, messages, system, tools, max_tokens, thinking, context_management, output_config and stream were equal, including JSON property order in these fields. |
| Remaining metadata difference | Within the encoded user identity, only the installation's device ID changed. Session ID and account field matched. |
| Thinking and signature | The scripted SSE response supplied an explicitly synthetic opaque signature. The official CLI persisted it alongside a thinking block and sent the same bytes on the relocated request. This experiment measures native round-trip fidelity. Provider-side cryptographic validation requires a provider-issued signature. |
| Failure that exposed a format rule | Treating each assistant row as a complete provider message left an unresolved archive hash when one stream contained thinking followed by a tool call. Grouping blocks in API order made the source digest verifiable before relocation. |

The measurements describe the official binary on macOS x64, in the same-host, cross-directory profile above. Each additional target harness, tool dialect, source format revision and live provider has its own verification path.

## Crossing into a different tool catalog

During a cross-harness load, the converter reads the selected message stream from the image. For a Claude receiver it emits native user and assistant rows, assigns fresh linked message identities and pairs tool results by call ID. The receiver creates its own request archive on the next native turn. The source archive remains available in the recovery directory. A foreign thinking block becomes ordinary historical text. Opaque reasoning receives a reference to the source archive. These projections require no inference. The current capture reader expects an actual completed native request before saving a restored Claude session again.

A packaged macOS x64 trial ran Claude Code → Codex CLI → Claude Code with a local scripted provider. The first Claude process read a marker. Codex's next request contained it and its native shell wrote a second marker. A new Claude installation resumed with both markers in its Messages request, executed Write and produced a checkpoint that Agent Capsule saved again. Neither foreign request contained the source test signature. The three native legs made two loopback requests each, and the two migrations made zero. This measures native persistence and execution with scripted tool selection.

## A rejected request at a native turn boundary

The pinned CLI completed a real Edit in a two-file project and updated its task list. The loopback server returned HTTP 429 on the next user turn. The CLI exited with status 1, appended the serialized request and wrote an assistant error row. That row had `isApiErrorMessage=true`, `error=rate_limit`, `apiErrorStatus=429`, and `failedResponseHadNoToolCall=true`. It had no `requestRef`. The file still contained a verifiable request with the previous completed answer and the unanswered user message.

Agent Capsule recognizes this terminal form after an earlier completed turn and a directly linked, tool-free new request. It verifies the archived request digest, matches both messages at the end of the request and surfaces the rejection in the recovery notes. The original transcript retains the native error, while the cross-harness view carries the unanswered user instruction. Ambiguous, unpaired and partial tool interactions remain ineligible. Each of Codex, Pi and DSH resumed this fixture, executed a native shell repair, verified the combined result and produced another saved checkpoint.

From the Claude project with a matching terminal transcript the corresponding commands are:

```sh
cap migrate --to codex --into ../codex-recovery
cap migrate --to pi --into ../pi-recovery
cap migrate --to dsh --into ../dsh-recovery
```

In this profile `ToolSearch` resolved the legacy `TodoWrite` under the CLI's task-tool configuration. The visible successful update had one completed item and one pending item. Each target received both statuses. The migration operations produced no provider requests.

## Manual compaction and the native task list

In the official CLI, an explicit `/compact` ran two loopback Messages requests. The transcript added a system row with subtype `compact_boundary`, a null physical parent and a `logicalParentUuid` pointing to the previous history. The next main-chain user row had `isCompactSummary=true` and referenced the boundary as its parent. A later turn emitted a new request archive. The reader checks the old logical parent and incoming summary link. It projects the effective post-compaction request from its archive. In the paired experiment, the first requests on the in-place and relocated branches each contained three messages. All nine top-level fields apart from installation metadata matched after mapping the declared roots.

Under the native task profile, ToolSearch advertised TaskCreate and TaskUpdate. Tool results carried a structured task ID and subject for creation, and an acknowledged ID, updated fields and status change for an update. The converter joins these receipts to successful calls in the selected prompt view. It carries task numbers as labels and keeps the last confirmed status. A real two-task fixture created task 1, completed it, created task 2, then received HTTP 429. The three receivers recovered `#1` completed and `#2` pending, continued the pending work and passed the combined file test.
