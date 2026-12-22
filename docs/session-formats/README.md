# Session formats

A saved session has at least three readers. The host reads its native history, the model receives an effective prompt, and the client renders a conversation. A tool result can be essential to the next request and invisible in the chat transcript. A valid log can also fail later during request serialization. These specifications identify which reader a claim has been checked against. Versions are the audited producers or runtime baselines. Each host page links the corresponding code and records its format history.

## Harness registry

| Harness | Analyzed baseline | Source representation | Logical topology | Historical tools |
| --- | --- | --- | --- | --- |
| [DeepSeek Harness](deepseek-harness.md) | 0.2.2-rc.3 · `39163dd` · 0.3.0-rc.3 audit | Released v4 event log | Ordered events with replaceable prompt surface | JSON-string calls, independent trace and result events |
| [Codex](codex.md) | CLI 0.135.0 · `4daceea` · Desktop 0.166.0-alpha.6 schema · CLI 0.179.0 audit | Responses rollout and app events | Linear items with explicit replacement history | Function arguments, raw custom-tool input, patch language |
| [Pi](pi.md) | 1.5.2 · `90ed3e3` · 1.10.0 audit | v3 append-only JSONL | Parent-linked entry tree, selected leaf | In-message tool calls and standalone tool results |
| [Pi Roam](pi-roam.md) | 1.11.0 · `d9f5a45` | Chord 4 server and worker stores | Idle main conversation and bounded fork ancestry | Text only in both directions. Tool calls and results are omitted. |
| [Claude Code](claude-code.md) | 2.1.332 · 2.1.352 audit | Project transcript, optional hashed request archive | Parent chain, sidechains, request-prefix references | Messages API tool-use and tool-result blocks |
| [Antigravity](antigravity.md) | SDK 0.1.24 · agy 1.5.20 · CLI 1.6.0 / Hub 2.42.0 release listing | Summary and trajectory databases plus full JSONL mirror | Root trajectory ordered by step index, separate child references | Planner call arrays and typed result steps |
| [T3 Code](t3code.md) | Server 0.1.17 · `fd21d9c` | SQLite V2 projections or a verified Claude Code or Codex log | Idle logical thread bound to a checkout or task folder | A verified native log keeps its tools. Logical threads transfer text. |

The pinned baselines remain the projection and benchmark contract. The 2026-12-18 latest-version checks are recorded independently in [compatibility.json](../../compatibility.json), with scope and evidence on each host page. An isolated Linux profile exercised setup and doctor with the five CLI binaries available for that audit, including installation through the DSH Web plugin manager. Desktop plugin activation and live Antigravity model continuation were not exercised in this audit.

T3 Code receives history through a Claude Code or Codex session. A local T3 project import requires explicit authorization. See [T3 Code import and receipts](t3code.md#receive-in-t3-code).

Pi Roam reads idle main conversations directly from local stores. Its [receiver plugin](pi-roam.md#registration-and-recovery) imports the text in a private session and consumes queued requests when Roam starts.

## Compare the five readers

| Dimension | DSH | Codex | Pi | Claude Code | Antigravity |
| --- | --- | --- | --- | --- | --- |
| Persistence | Plain or framed Zstandard JSONL | Plain rollout JSONL | Plain session JSONL | Plain transcript plus content-addressed rows | SQLite/WAL, opaque trajectory blobs, full mirror and sidecars |
| Workspace binding | Escaped cwd bucket and header cwd | Header cwd, runtime workspace roots | Encoded cwd bucket and header cwd | Project key and message cwd | Local file URI in summary row |
| Who supplied context? | Typed message source, system surface | Developer/system roles plus Desktop text envelopes | Resource loader, custom messages and context edits | Transcript meta/summary flags plus wire archive | Step source and request/metadata envelope |
| Read, edit and execute | Numbered text, string edit, bash/workdir | Shell tools, apply-patch grammar | Raw text, batched literal edits, bash | Read/Edit/Write/Bash, deferred declarations | CLI and SDK parameter sets, typed or generic receipts |
| Reasoning | Reasoning blocks and provider replay metadata | Summary/content and opaque Responses fields | Typed thinking and signature metadata | Signed thinking and redacted blocks | Source planner metadata retained in mirror |
| How to continue | Running plugin registers and refreshes sidebar | Interactive rollout, receiver provider, file-backed history | Switch session through extension or open native file | Resume project-bound UUID in Claude | Source export to four hosts. Incoming project attachment seeds a new chat |

For the five readers above, scoped discovery matches canonical workspace and linked Git worktree roots exactly; it does not recursively match subdirectories. Use `cap sessions --dir ./subproject` to select a subdirectory or `cap sessions --all` to search across projects. Capture uses the session's actual project binding. A logical project match does not make two worktrees' dirty files interchangeable. [Worktree lookup](../../src/worktree-roots.ts) · [Host registry](../../src/harnesses/registry.ts) · [Measured routes](../MIGRATION-MATRIX.md)

## Ambient catalog

The shared display reader recognizes the following complete, outer input packets. This inventory describes the parser's reserved names. It does not imply that each client generates all of them.

Input packets: `INSTRUCTIONS`, `app-context`, `codex_apps_client_time_context`, `codex_apps_open_page_instructions`, `codex_internal_context`, `collaboration_mode`, `environment_context`, `external_browser_tabs`, `ide_opened_file`, `ide_selection`, `image_resize_notice`, `in-app-browser-context`, `lifeos-ascent-delta`, `lifeos-memory-delta`, `lifeos-memory-health`, `lifeos-system-delta`, `model_instructions`, `multi_agent_mode`, `multi_agent_role`, `permissions instructions`, `recommended_plugins`, `skills_instructions`, `system-reminder`, `task-notification`.

The prefix `external_codex_apps_*` also matches UI actions. `send_user_message_question_reply` unwraps a validated array of human answers. On assistant text, `oai-mem-citation` and the external-app prefix have special treatment. A generated historical handoff footer is recognized by its specific signature. An `# AGENTS.md instructions for …` header can precede an `INSTRUCTIONS` packet. `# Files mentioned by the user:` yields the trailing request or an attachment display name. The title collapses whitespace and takes up to 80 code points from the cleaned preview.

Recognition is line-delimited and role-sensitive. Preserve fenced examples, unclosed packets, unknown tags and ordinary inline prose. A nested `workspace_roots` or `subagents` field is consumed with its reserved enclosing packet. A cleaned row that still contains media or a tool call survives. An empty user bubble does not. Antigravity additionally recognizes a complete request-plus-metadata envelope; Claude request archives need row provenance to distinguish invisible text within a combined user message. [Display reader](../../src/desktop-text.ts) · [Antigravity packet reader](../../src/harnesses/antigravity/steps.ts) · [Claude checkpoint reader](../../src/claude-checkpoint.ts)

## What an image can promise

For byte framing, manifest fields and full versus delta archives, see the [Capsule image format](../CAPSULE-IMAGE-V1.md).

In v1, `native[]` addresses ordered source segments. `view.header`, `view.messages[]` and `view.model` address the portable request view. Optional `hiddenUserRows` and `summaryRows` preserve visibility distinctions. The image names its producer, cwd and optional leaf. It can reference workspace, resources, Git, artifacts and policy trees, external service declarations, parent and branch, plus redaction and workflow-selection metadata. The order of message arrays and observable JSON property order matter to native request comparisons. [Image schema](../../src/types.ts) · [Image lifecycle](../../src/image.ts)

The five profiles in the comparison table can represent supported human text, assistant text, paired historical tool I/O and the associated project at a closed checkpoint. Choose project files with `-w none|used|git|all` and skills separately with `-s none|local|auto`. Native fidelity refers to the admitted, sanitized source representation. Credential redaction, path relocation, distillation and identity changes deliberately change bytes. In particular, an Antigravity native segment contains mirror rows, not a backup of its private trajectory database. The recovery log records receiver changes. Comparing the rendered bubbles alone cannot prove request fidelity.

**V2 design questions.** Three additions would make transfer claims easier to test across providers:

1. Give each projected block an addressable source coordinate and a disposition (visible, prompt-only, summary, opaque or omitted). A receiver could explain exactly which part of a merged user message it hid.
2. Give attachment references content digests, MIME types, producer scope and a rebinding policy. A locally available blob, an uploaded provider file ID and an unresolved remote reference need different recovery checks.
3. Represent cross-session edges, compaction boundaries and host-bound tool state with typed dependencies. Declare whether a receiver can restore each dependency, substitute a historical record, or only attach resources. Record the evidence for that decision alongside the target format version.

These are proposed extensions. Interoperable Context identifies shared skills, instructions and artifacts as portable resources while recognizing privacy interests in histories and internal state. A transferable session needs explicit selection, provenance and receiver capability checks in addition to a common container. The letter sets a direction and specifies no session wire encoding. [Interoperable Context letter](https://interoperable-context.org/letter)

## Upgrading a host

1. Capture a minimal fictional conversation in the new runtime. Record the app/build and variant, schema difference, and a continuation request or UI observation. Strip paths, credentials, IDs and business content before committing a fixture.
2. Update the affected page's **Spec Revision**, **Last Verified Date**, **Analyzed Harness Version** and changelog. Identify the last version actually verified by the relevant reader.
3. Add a sanitized positive fixture and an adverse case under the [regression corpus](../../test/regression-corpus/README.md) or the matching dialect suite. For UI changes compare visible history. For model-facing changes reopen the session and inspect the next request and native tool result.
4. Update the adapter, pin and contract together. Run `bun run check`, the full sandbox suite with `bun run test`, the public-path check and the capability matrix. Keep speculative schema support out of a verified route. [Contributor checklist](../ADDING-A-HARNESS.md)
