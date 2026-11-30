# Antigravity migration

Capsule can discover a closed Antigravity App conversation that has a full text mirror, bind it to its indexed workspace, and project the supported steps into another harness. The native Antigravity backend also maintains a binary trajectory. Full Desktop restore, foreign-history import into Antigravity, and preservation of provider-side reasoning state require separate host evidence.

## What identifies a conversation

| Source | Layout and evidence | How Capsule uses it |
| --- | --- | --- |
| Antigravity App | The project owner's macOS inventory identified `~/.gemini/antigravity/conversation_summaries.db`, `conversations/<uuid>.db`, and `brain/<uuid>/`. | Match the UUID in the brain directory to the workspace URI and step count in the summary index. |
| Antigravity CLI and IDE | Google documents separate `~/.gemini/antigravity-cli` and `~/.gemini/antigravity-ide` transcript roots. | Discovery checks all three native roots by default. An explicit CAPSULE_ANTIGRAVITY_HOME restricts the scan to one profile. The official CLI 1.5.20 produced a full mirror and single-workspace index that Capsule discovered and packed. |
| Python SDK | The macOS x64 experiment with `google-antigravity==0.1.24` created a 32-hex conversation ID, a trajectory SQLite database in `save_dir`, and two log mirrors under `app_data_dir/brain/<id>/.system_generated/logs/`. | Provides a real writer and a request-level test oracle. The SDK experiment did not create the Desktop workspace summary index. |

The App's Electron support directory holds UI state. Reading a title there would give no evidence that the historical messages can be resumed. The summary database supplies discovery metadata, and each conversation database carries ordered steps plus opaque metadata, generation and executor records. The plaintext mirror exposes a narrower, independently inspectable surface. [Google hook fields and transcript locations](https://antigravity.google/docs/hooks) · [Native CLI resume](https://antigravity.google/docs/cli/commands/resume/) · [SDK session lifecycle](https://antigravity.google/docs/sdk/lifecycle/)

## Capture and projection

1. Discovery reads a stable private copy of the summary database and its committed WAL. The adapter accepts one explicit local file URI, either directly in a text cell or in a one-element JSON array. The caller's canonical workspace or one of its linked worktrees must match. Unsupported encodings and ambiguous multi-root sessions require further evidence.
2. Native capture reads `transcript_full.jsonl` in 64 KiB blocks. It checks the source generation and the indexed step count. The compact mirror can contain clipped data. A compact-only conversation is reported as skipped.
3. The native stream retains the source records in append order under Capsule's normal credential sanitation. The projected prompt uses `step_index` order. These orders can differ even when the host is fully idle. An out-of-order row spills to a temporary SQLite index until its predecessor arrives. A missing or duplicate coordinate fails capture.
4. In a real SDK transcript, human prompts were wrapped in `<USER_REQUEST>` followed by `<ADDITIONAL_METADATA>`. The surface projector unwraps that complete envelope before applying the existing desktop title and message cleaner. System notifications and internal thinking remain in the captured native records. Visible assistant messages retain their original text.
5. A planner row declares native calls and their argument objects. A single anonymous `GENERIC` result can pair with one outstanding call. The observed typed `VIEW_FILE` and `CODE_ACTION` results identify a read and a write when each has exactly one matching call. Multiple indistinguishable pending calls need a native identifier. Capsule refuses that case instead of guessing which file a result describes.
6. Regular conversation artifacts, generated files under `.system_generated/steps/`, and files under `.system_generated/logs/media/` are captured as a dedicated image tree. Existing credential filters and share auditing cover this tree. Bundles carry its reachable objects. Restore writes the files under the recovery directory's `artifacts/`, separate from the receiver's workspace and Skill loaders. Source symlinks and special files are rejected. When a tool result names the corresponding step's external `output.txt`, the projected result uses its verified UTF-8 contents within the message size limit.

An ordinary save requires a terminal assistant response. Active self-capture can use a verified closed prefix; files that cannot be assigned to a closed step block that operation. It fails closed on ambiguous tool pairs, a missing external result, unknown compression boundaries, explicitly truncated fields and unsupported multimedia or child-trajectory references. A separate native experiment opened a one-pixel PNG using the actual SDK tool. The mirror emitted a media object with an image MIME type and an absolute path under the conversation’s own `.tempmediaStorage/`. This differs from the owner-observed Desktop `logs/media/` location. An unreferenced screenshot can be kept as an artifact without claiming the receiver's model saw it. A checksum of a binary payload does not describe its prompt-level meaning.

## Capturing the caller while its command is running

The installed SDK executed the bound Capsule launcher through its own `run_command` tool inside a sandbox. The fixture supplied one Desktop workspace-index row for the SDK-generated conversation. The command selected the native ID from the running process, restored one Pi session in the same working directory, preserved the previous business turn and omitted the active transfer request. The loopback provider received requests with 2, 4 and 6 messages during the two SDK conversations. Capsule made zero provider requests. Physical Desktop self-capture is a separate acceptance check.

Capture verifies the pending command against its actual arguments and canonical workspace. A read or failed capture attempt can precede it. A source write, multiple indistinguishable calls, a changed source or an artifact with unknown step ownership stops capture. Only the closed native prefix reaches the image.

## Native experiment and a negative control

A loopback HTTP endpoint returned deterministic Chat Completions stream frames. The installed Google SDK and its native harness selected the tools, wrote the trajectory, closed the first connection and resumed through a second `Agent` instance. No account or hosted model was involved.

| Experiment | Observation |
| --- | --- |
| Two-turn native continuation | The provider received 2 messages in the first request and 4 after resume with the same native conversation ID. |
| Real file read | The SDK executed `view_file` on a generated text file. Its schema declared 1-based inclusive line numbers, up to 800 lines and 46,080 bytes per view. The full mirror recorded a `VIEW_FILE` result. The resumed request contained earlier tool history. |
| Parallel read and write | A single planner response called `view_file` and `write_to_file`. The mirror appended logical steps in order `0,2,1,3,4,5,6`. The read and write produced different result types. Request sizes were 2, 5, and 7 messages. |
| Seeding foreign typed steps | An independently created `Conversation(connection, history=[userStep, assistantStep])` exposed both steps through its Python history property. The foreign sentinel appeared in **zero of two actual provider requests**, including a fresh connection after native resume. |

The parallel-tool fixture preserves the on-disk order and native result shapes. Its project path and timestamps are replaced with deterministic test values. Capsule's tests pair it with a synthetic Desktop summary row based on the owner's App schema. This tests the adapter independently of any Desktop account. [Captured SDK mirror](../../test/fixtures/antigravity/sdk-0.1.24-parallel.jsonl) · [Restore, audit, ordering and WAL regressions](../../test/antigravity-source.test.ts) · [Official local endpoint configuration](https://antigravity.google/docs/sdk/local-models)

The tested macOS x64 `agy` binary was version 1.5.20. ACP initialization advertised native resume support. Native session creation and listing in the isolated unsigned profile returned an authentication-required response. Google's public lifecycle API documents selecting an existing host ID. Hook inputs expose the current ID, transcript path, workspace and native step number to the hook process. In the isolated native SDK experiment, the actual `run_command` process also carried `ANTIGRAVITY_CONVERSATION_ID` and `ANTIGRAVITY_TRAJECTORY_ID`, and the pending shell call already appeared in the mirror. The published hook contract and its documented injectable step types cover user, system and error notices. The release gate for an incoming route is an imported conversation that the App can list, reopen, send to its model and use for a native tool call. The negative control demonstrates why an in-memory history list cannot satisfy that gate. [Google hook contracts](https://antigravity.google/docs/hooks) · [CLI resume behavior](https://antigravity.google/docs/cli/commands/resume/)

### Native conversation management and imports

The CLI 1.5.20 distribution ships a `conversations` Skill documenting five service methods. `CreateConversation` accepts a project, execution environment, title, tags, model and an optional initial user prompt. `ListConversations` and `GetConversation` retrieve metadata. `UpdateConversation` changes annotations, and `DeleteConversation` removes the conversation. These documented methods expose no argument for ordered historical user and assistant turns, tool-result pairs or workspace rebinding. Pasting a transcript into the initial prompt would create a new user turn with different roles. The installed CLI’s positive native resume and the SDK’s negative foreign-history control measure that distinction at the provider boundary. [Google's conversation management release](https://antigravity.google/docs/changelog?tab=hub) · [Official CLI provider configuration](https://antigravity.google/docs/install?tab=cli)

## Run a schema-only probe on a disposable project

Create and close a short conversation in a disposable project, then run the following from the Capsule repository, substituting the path to that project.

```sh
python3 scripts/probe-antigravity.py --workspace /path/to/disposable-project
```

Use `--conversation <conversation-id>` to select just one known brain directory if the index format is unfamiliar. The probe reads at most three mirrors, 32 bounded records per mirror, and has a four-second deadline. It reports known field names, value types, enumerated step/tool shapes, and wrapper presence. It emits no conversation IDs, full paths, titles, message text, argument values or unknown tool names. Its default unscoped database inventory reads the immutable base. A workspace-scoped probe uses a private local copy of the current main database and WAL to find matching IDs. `boundedOrIncomplete` identifies sampling limits; a newly flushed session may require a second run.

For receiver verification use a fresh account-owned native test conversation with a harmless unique phrase, one file edit and an ordinary follow-up. Record the app version and three booleans for sidebar visibility, provider-request marker preservation and successful post-resume native tool execution. The fixture and those checks distinguish host-level restore from a transcript displayed by an external viewer. [Probe source](../../scripts/probe-antigravity.py) · [Capability matrix](../MIGRATION-MATRIX.md)

## Native receiver continuation on macOS x64

The seven-row fixture came from the official Antigravity SDK 0.1.24. It contains two human turns and parallel file read/write calls whose receipts arrived out of index order. The probe supplies a synthetic Desktop summary row for discovery. Each receiver loaded that history, sent the next request to a loopback provider, executed a native file write and included its result in a second request. Capture and import made zero provider requests.

| Receiver | Native listing and reopen path | Continuation | In-place grab, final run |
| --- | --- | --- | ---: |
| Pi 1.5.2 | `SessionManager.list` and coding-agent session resume | `write` | 57.5 ms |
| DeepSeek Harness 0.2.2-rc.3 | Live Capsule plugin, workspace sidebar index, session persistence and agent resume | DeepSeek Messages and `write` | 99.0 ms after `/cap recent` |
| Codex CLI 0.135.0 | App server `thread/list`, `thread/read` and CLI `exec resume` | `apply_patch` | 61.1 ms |
| Claude Code 2.1.332 | SDK 0.3.332 `listSessions` with the IDE filter, `getSessionMessages` and CLI `--resume` | `Write` | 56.4 ms |

DSH took an additional 78.8 ms to display the numbered list. Its cold chat command with a project path took 182.3 ms. These are individual local observations. The real receiver processes used a deterministic loopback reply and a synthetic project. Actual Electron interactions and incoming migration into Antigravity require separate experiments. Twelve attempts are recorded, including a stale plugin build, a misconfigured isolated Codex helper and a missing source module during development. [All attempts, hashes and scope](../../benchmark/capabilities/antigravity-outbound.json)

### Rerun a receiver

Run from the repository root with the pinned runtime checked out or installed. Create a writable receipts parent and use a fresh subdirectory name for each attempt. DSH reads its own TypeScript configuration and the checked-in Capsule bundle. Set `CAPSULE_NODE24` to the supported Node binary if the default runtime is older.

```bash
mkdir -p "$RECEIPTS"
bun scripts/sandbox-test.ts --local-network --read "$CAPSULE_DSH_RUNTIME" --write "$RECEIPTS" -- \
  "$(command -v bun)" --tsconfig-override "$CAPSULE_DSH_RUNTIME/tsconfig.json" \
  "$PWD/benchmark/probes/antigravity-receiver.ts" dsh "$CAPSULE_DSH_RUNTIME" "$RECEIPTS/dsh-01" recent
```

Omit `recent` for the cold path. For the other hosts use the same sandbox runner, omit the DSH TypeScript override and pass `pi <runtime-checkout> <attempt-dir>`, `codex <codex-binary> <attempt-dir>` or `claude <claude-binary> <attempt-dir> <sdk.mjs>`. Grant `--read` for the chosen runtime and, for Claude, its SDK directory. Each attempt writes the request bodies and its result under the specified output directory. Run with synthetic data: raw request bodies contain sandbox paths and the receiver's own instructions.

## What the target CLI can recover today

A separate macOS x64 experiment used the official `agy` 1.5.20 binary and two fresh home directories. The source CLI wrote two synthetic user turns and two fixed assistant replies through a local Gemini-compatible endpoint. After both CLI processes exited, the experiment copied the trajectory and summary SQLite databases with the SQLite backup API, then copied the selected brain directory and the summary protobuf into the empty receiver profile. Moving the closed native state made zero model-protocol requests. Constructing the original two turns made two loopback requests.

The receiver's ACP `session/list` returned the original ID before resume. The next native request included the two original user prompts and both assistant replies in order, byte for byte. Its native `read_file` tool read a marker available solely in the new working directory. The second request carried those bytes back. This establishes a CLI backup control using a closed, single-session sender and an empty receiver. Copying a complete summary database into an existing account could replace other conversations. The experiment does not authorize that operation.

**The workspace binding did not move.** The receiving CLI accepted a different working directory and its tools could access that directory. Its summary database still contained the original workspace URI even after resume. The system instructions contained both paths. Passing `cwd` to `session/list` also returned the session. A picker hit alone cannot prove project reassignment.

The CLI documents resuming by ID, continuing by an absolute directory lookup, renaming and forking sessions, and importing an existing Antigravity App conversation through the picker. The documented fork keeps the current workspace. We found no supported operation that reassigns a saved trajectory's workspace URI or inserts completed *foreign* tool calls and their results as passive native history. Hook `injectSteps` accepts user, system and error messages. Replaying a historical tool as an executable invocation could repeat source-side effects. A first-class receiving adapter still needs a verified passive history writer and a workspace rebind that the desktop index and model request both honor. [Official resume and App import](https://antigravity.google/docs/cli/commands/resume/) · [CLI commands](https://antigravity.google/docs/cli-reference) · [CLI settings and fork behavior](https://antigravity.google/docs/cli/using) · [Hook input types](https://antigravity.google/docs/hooks)

### Detecting an incomplete capture

During a new turn in the official CLI, the previous summary remained idle at two steps while both the native database and the full mirror had already advanced to four. On exit, the summary and mirror agreed at five. Capsule checks the logical step count, the closed transcript tail and the lifecycle columns available in that profile, then verifies the index again after reading. A killed, busy, canceling or unrecognized state never qualifies for an ordinary save. A verified active caller can use its closed prefix while busy. Legacy indexes without lifecycle columns retain the transcript checks. [Lifecycle regressions](../../test/antigravity-lifecycle.test.ts)

## A handoff from inside the official CLI

The foreground shell in Google's SDK 0.1.24 supplied the same conversation and trajectory ID. In the official `agy` 1.5.20 CLI, an ordinary root chat supplied **two different IDs**. We queried the virtual project's native databases from that shell. The summary named a root conversation and the single trajectory row paired the supplied trajectory ID with that conversation's cascade ID. Capsule checks this pair before trimming the open control turn. An unrelated trajectory or a child conversation cannot authorize the trim.

The independent CLI probe starts with empty profiles, creates a fictional business turn, reopens it by native ID and asks the foreground tool to run the installed Capsule launcher. It checks the receiving Pi session for the original business turn and for the absence of the handoff instruction. The source CLI talks only to a loopback Gemini endpoint. Its own index and trajectory database are generated by the Google binary. This complements the SDK experiment, which uses a supplied workspace index. [CLI probe](../../benchmark/probes/antigravity-cli.py) · [CLI runs and receipt hashes](../../benchmark/capabilities/antigravity-cli-caller.json) · [SDK runs](../../benchmark/capabilities/antigravity-active-caller.json)

On Linux x64, the official 1.5.20 CLI repeated all three checks in a separate sandbox. Its native `read_file` returned the fixture bytes. The foreground shell verified the two IDs against the host's SQLite root trajectory and workspace. A second native run then handed the previous business turn to one new Pi session and omitted the current command. The Linux and macOS experiments used the same Capsule CLI bundle. The four native receiving apps in the table above were exercised on macOS x64.

### Which text belongs to the user?

In an actual CLI transcript the first user turn can contain three consecutive blocks. The first wraps the user's input, the second supplies ambient metadata, and the last records a change to the host settings. A later turn can omit the settings block. Capsule projects the text inside a complete host envelope and keeps the original bytes in the native log. A literal example typed in the middle of a sentence remains visible. The regression checks the first and last titles after each native turn closes and compares both visible messages in the receiving Pi conversation byte for byte.

A CLI shell result can also have a complete copy in its step's `output.txt` even when the inline text never mentions that filename. In the observed recordings the inline event prefixed the copy with creation and completion times. Capsule checks the originating tool, step number, wrapper, byte length and SHA-256 before accepting the duplicate. A disagreement leaves the capture unpublished. [Source and regression tests](../../test/antigravity-source.test.ts) · [Native CLI receipts](../../benchmark/capabilities/antigravity-cli-caller.json)


### Receiving a capsule as project context

A Pi capsule was attached to an existing project on macOS x64. The official Antigravity CLI 1.5.20 sent one request to a loopback Gemini endpoint in a fresh chat. The request included the source project instruction, the installed skill’s description and a quoted excerpt from the earlier conversation. A control with a manually activated rule included the first two markers only. The shipped attachment writes an always-on rule for the excerpt. The receipt records the CLI binary and final request hashes and all four experiment attempts. This test covers CLI project discovery and first-request contents. [Reproduction probe](../../benchmark/probes/antigravity-workspace-attach.py) · [Receipt](../../benchmark/capabilities/antigravity-workspace-attach.json) · [Attach to a project](../ADDING-A-HARNESS.md#antigravity-workspace-handoff)
