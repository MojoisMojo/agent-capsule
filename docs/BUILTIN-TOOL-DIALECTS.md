# Built-in Tool Dialect Translation

When a session moves from one harness to another, Capsule rewrites historical tool calls and results into the receiving client’s native tool vocabulary while preserving the original, unmodified source records inside the capsule archive. Everything runs deterministically on local files—zero model calls and zero historical tool re-execution ([translator](../src/tool-dialects.ts) · [streaming converter](../src/migration/conversion/dialect.ts)).

Pinned reference versions in this specification:
- **Pi `1.5.2`** (`90ed3e3b14b58c48193a467e4d5af035570ce56d`)
- **DeepSeek Harness `0.2.2-rc.3`** (`39163dd30f703a79079e2d2446545cff3c453738`)
- **Codex CLI `0.135.0`** (`4daceea869704f9f35e0a3949fc34711ef978a4e`) & **Claude Code `2.1.332`**

### Antigravity source dialects

The Google SDK 0.1.24 and the official `agy` CLI 1.5.20 advertise different tools. Capsule checks the recorded fields before translating a call. A transfer preserves the original result in history. Continuing the conversation uses the target’s current tool catalog.

| Task | SDK or App-style record | Official CLI record | Receiver behavior |
| --- | --- | --- | --- |
| Read | `view_file(AbsolutePath)` | `read_file(Path)` | An unqualified read maps to a native file read. Line windows, byte offsets and Skill-specific reads retain their original result. |
| Write | `write_to_file(TargetFile, CodeContent, Overwrite)` | `write_file(Path, Content, Overwrite)` | Explicit full overwrites carry the requested text. The captured workspace records the actual bytes, including a final newline added by the source. Create-only, append and artifact operations retain their source constraints. |
| Edit | `replace_file_content` and `multi_replace_file_content` | `edit_file(Path, Target, Replacement)` | An ordinary CLI edit replaces all literal occurrences. The translator checks whether the receiver supports this operation. Line-bounded and compound SDK edits stay in the historical tool record. |
| Shell | `run_command(CommandLine, Cwd, …)` | `run_command(CommandLine, toolSummary, WaitMsBeforeAsync, …)` | The recorded foreground command and result stay paired. A CLI invocation can omit an explicit working directory. Private terminal handles and persistent jobs stay with the source. |
| Search | `grep_search`, `find_by_name`, `list_dir` | Determined by the recorded argument shape | Explicit literal or regex, basic glob, and simple directory listings map when the destination supports them. Unmatched filters and host-specific options stay in the archived call. |

The native source profile has been exercised against four receiving runtimes. Each row of the regression matrix states which host actually reopened the conversation. [Tool definitions](../src/harnesses/antigravity/dialect.ts) · [Antigravity migration experiments](reports/antigravity-migration.md)

## 1. Native Tool Rosters & Schema Identification

- **Pi** registers `read`, `bash`, `edit`, and `write` by default via `createCodingTools()`, plus optional `grep` (ripgrep), `find` (`fd`), `ls`, and `powershell` via `createAllTools()` ([Pi tool factories](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/index.ts)).
- **DeepSeek Harness (DSH)** composes tools from profile presets: the standard preset enables `read`, `write`, `edit`, `glob`, `grep`, shell (`bash` on POSIX, `pwsh` on Windows), `todo_write`, `working_directory`, and host-control plugins, plus `read_image` when attachments are active (`apply_patch` and `str_replace_editor` are opt-in plugins; see [base composition](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/bundle/base/cordis.patch.yml) · [standard preset](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/bundle/web-app/presets/standard.patch.yml) · [filesystem tools](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-fs/src/index.ts)).

To avoid mistaking a user’s custom tool for a built-in one of the same name, Capsule checks explicit runtime built-in markers first and falls back to full structural schema matching—verifying parameter names, nested property/item/union types, and the exact `required` set. For example, a custom `read` tool requiring `query`, or a `todo_write` whose items use `id` instead of `content`, stays untouched as custom history.

Booting DSH’s upstream `collectToolCatalog()` yields 77 tool declarations across 75 names; Capsule locks 79 structural signatures (including top-level union branches) in its [generated catalog](../src/tool-dialects-catalog.ts), verified by a Node.js 24 SHA-256 oracle test alongside positive and same-name negative collision tests ([upstream collector](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/scripts/gen-tool-catalog.ts) · [oracle tests](../test/tool-dialects.test.ts)).

## 2. Three Deterministic Translation Contracts

| Contract | How Capsule Translates It | What the Receiving Model Sees |
| --- | --- | --- |
| **Semantic mapping** | Rewrites recognized argument shapes into active native tools, normalizes output envelopes, and keeps truncation/clipping notices. | Native tool names, valid parameters, clean output text, accurate error flags, and an audit trail. |
| **Stateful folding** | Folds sequential state snapshots and turn resets in order into a single current-state projection. | The latest effective `Todo` list and item statuses. |
| **Host-specific history** | Preserves a readable completed call/result record when the target lacks an equivalent host service. | Clear historical context plus suggested target-native primitives. |

Both the single-call mapper (`BuiltinCallMapping`) and streaming coordinator (`src/migration/conversion/dialect.ts`) run synchronously in one pass, pairing call IDs with streamed results from disk spools and correcting `isError` semantics across harnesses ([implementation](../src/tool-dialects.ts) · [tests](../test/tool-dialects.test.ts)).

## 3. Filesystem & Search Mapping (`Pi ↔ DSH`)

Required fields are marked with `!`. Relative paths resolve against the session’s active working directory.

| Operation | Pi Schema | DSH Schema | Translated Target Call |
| --- | --- | --- | --- |
| Read text | `read({path!, offset?, limit?})` | `read({file_path!, offset?, limit?})` | Native `read` with `path` ↔ `file_path` renamed |
| Full write | `write({path!, content!})` | `write({file_path!, content!})` | Native `write` with full byte-identical content |
| Targeted edit | `edit({path!, edits!: [{oldText!, newText!}]})` | `edit({file_path!, old_string!, new_string!, replace_all?})` | Native `bash` invoking the pinned transactional Node edit script |
| Content search | `grep({pattern!, path?, glob?, ignoreCase?, literal?, context?, limit?})` | `grep({pattern!, path?, include?})` | Active native `grep`, or shell-quoted `bash` + `rg` on Pi’s 4-tool default roster |
| File search | `find({pattern!, path?, limit?})` | `glob({pattern!, path?})` | Active `glob` / `find`, or native `bash` + `rg --files` |
| List directory | `ls({path?, limit?})` | Shell listing or opt-in `str_replace_editor view` | Native `bash` directory listing with source pagination noted |

### Subtle Behavioral Differences Handled Automatically

- **Edit canonicalization & exact transactions.** Pi’s `edit` matches every block against the *original* file simultaneously (supporting NFKC/quote/dash/space fuzzy matching while preserving BOMs and mixed CRLFs, plus legacy single-edit argument shapes), whereas DSH’s literal `edit` decodes fatal UTF-8, strips BOMs, normalizes CRLF, matches once or `replace_all`, and restores the dominant line ending from the first 4,096 chars ([Pi edit](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/edit-diff.ts) · [portable Pi tx](../src/tool-dialects-edit.ts) · [DSH edit](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/fs-local/src/fsio.ts) · [portable DSH tx](../src/tool-dialects-dsh-edit.ts)). Because naive schema-only rewriting would change multi-edit semantics, historical edits project as a self-contained native `bash` Node transaction (checking inode/size/timestamps, preserving `chmod` bits independent of `umask`, and never running during migration itself), while *new* turns use the target’s native `edit` tool. Oracle tests run real Pi and DSH edit implementations inside `srt` across simultaneous dependent edits, fuzzy Unicode, mixed CRLF, BOMs, and shell-metacharacter filenames.
- **Read windows.** Both readers use 1-based `offset` and line `limit`, with DSH capping `limit` at `2000` lines; Pi reads exceeding `2000` clamp the translated call argument to `2000` while retaining the full captured output text and logging the cap adjustment ([Pi read](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/read.ts) · [DSH read](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-fs/src/read.ts)).
- **Search & listing policies.** Pi `grep` escapes literal patterns and scopes case-insensitivity via `(?i:...)` when mapped to DSH `grep`, while `find` / `glob` / `ls` preserve captured ordering and truncation notices and note the receiving tool’s ignore/sorting policy in the handoff ([Pi grep](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/grep.ts) · [DSH grep](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-fs-search/src/grep.ts) · [Pi find](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/find.ts) · [Pi ls](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/ls.ts) · [DSH glob](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-fs-search/src/glob.ts)).

## 4. Result Envelopes & Error Semantics

| Tool | Pi Result Shape | DSH Result Shape | How Capsule Normalizes |
| --- | --- | --- | --- |
| `read` | Raw text + `[...]` truncation footer | `<path>`/`<type>`/`<content>` XML-like envelope with `N: line` numbering | Unwraps recognized DSH line numbers or adds line numbers from Pi’s offset, keeping truncation notices intact. |
| `write` | `Successfully wrote to PATH` | Envelope noting `Created file` or `Updated file` | Preserves original text with an imported-result label and create/update provenance. |
| `edit` | Block count + diff summary | Literal replacement confirmation + diff metadata | Keeps historical output clearly labeled under the transactional `bash` call. |
| `grep` | `path:N: match` (`path-N- context`) | Total count + per-file `Line N: match` groups | Rewrites grouped DSH output into `path:N:` coordinates and preserves clipping notices. |
| `glob` / `find` | Newline-separated paths + page notices | Paths + mtime/sample/spill notices | Preserves displayed order, paths, and truncation footers. |
| `bash` | Combined stdout/stderr, tail clip, `Command exited with code N` (`isError: true` on non-zero) | Separate stdout / `[stderr]`, `[exit code: N]` (`isError: false` for normal non-zero command exits) | Preserves full output and flips `isError` deterministically for recognized non-zero foreground shell exits. |

See upstream renderers for exact truncation boundaries (`2000` lines / `50 KiB`): [Pi truncation](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/truncate.ts) · [DSH read renderer](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-fs/src/read-render.ts) · [Pi bash](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/bash.ts) · [DSH bash renderer](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/shell/tool-bash/src/render.ts).

## 5. Shell, Working Directory & Path Relocation

- **Timeouts & `workdir`.** Seconds (Pi `timeout`) and milliseconds (DSH `timeoutMs`) convert losslessly. A DSH `workdir` becomes a quoted `cd ... || exit` prefix so a missing directory never executes subsequent commands in the wrong folder ([DSH bash](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/shell/tool-bash/src/index.ts) · [DSH working_directory](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/session/tool-working-directory/src/index.ts)). Background shell jobs, persistent shell state, and PowerShell (`powershell` / `pwsh`) sessions stay tied to the source host and project as readable audited history.
- **Safe path relocation.** Before rewriting paths, Capsule normalizes source-specific syntax (Pi `@` prefixes, `file://` URIs, Unicode spaces) and maps captured workspace/resource roots to the target directory. `~` paths resolve only against the captured source-home binding—if a file lived outside the captured roots, Capsule leaves it as audited history and **never** silently points it at the recipient’s `$HOME` ([path relocation](../src/migration/tools/paths.ts)).

## 6. Task State (`todo_write`) & Host-Bound Services

DSH’s `todo_write({todos: [{content, status}]})` (`pending` | `in_progress` | `completed`) uses last-write-wins snapshots until a new `turn/start` clears the surface ([todo plugin](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/todo/tool-todo/src/index.ts)). Capsule’s streaming importer folds those snapshots and resets in order so the latest active checklist survives in target-visible context, while rewriting historical calls into completed snapshots.

Host-bound DSH tools retain their source schemas for historical interpretation; when the target harness lacks an equivalent service, Capsule preserves the completed call/result pair alongside an explicit capability note pointing the model at target-native primitives:

| Source-Native DSH Tool | Parameter Contract | Host State & Target Alternative |
| --- | --- | --- |
| `read_image` | `file_path!` | Attachment IDs, media limits, and model modalities; re-read image natively when supported. |
| `apply_patch` | `input!`, optional escalation | Multi-file add/update/delete/move patch grammar; use target `read`/`edit`/`write`/`bash`. |
| `str_replace_editor` | `command!`, absolute `path!`, `file_text?`, `insert_line?`, `new_str?`, `old_str?`, `view_range?` | Opt-in legacy editor (`view_range` is 1-based inclusive with `-1` = EOF; `insert_line` is 0-based). |
| `skill` | Exact `name!` | Skill registry activation and receiving loader precedence. |
| `job_list` / `job_output` / `job_kill` | `{}`, `{job_id!, wait?, timeout_ms?}`, `{job_id!, reason?}` | Source background job table and output cursors; inspect or restart processes via target shell. |
| `schedule_create` / `list` / `view` / `edit` | `{title!, prompt!, rrule!, target!}`, `{active?, limit?, offset?}`, `{id!}`, `{id!, action!, expectedUpdatedAt?}` | Source scheduler state and optimistic task revisions. |
| `get_goal` / `create_goal` / `update_goal` | `{}`, `{objective!, max_goal_rounds?}`, `{goal_id!, revision!, action!, ...}` | Source goal authorization and versioned state transitions. |
| `ask_user_question` / `exit_plan_mode` | `{questions!}`, `{plan!}` | Human prompt and plan-approval state in the receiving UI. |
| `subagent` / `subagent_fork` / `list_subagent_models` | `{description!, prompt!, ...}`, `{provider?, model?}` | Source agent tree, inherited context, and model routing. |
| `send_message` / `interrupt_agent` / `list_agents` / `wait_agent` | Agent ID + message / `{timeout_ms?}` | Live source agent mailbox and task coordination. |
| `workflow` | `script!`, `meta!`, optional args/background | Source workflow engine and subagent policy. |
| `web_search` / `web_fetch` | `queries!` or `url!` | Provider credentials, network policy, and fetch sanitization. |
| `office_render` / `office_convert` / `office_recalculate` | `input!`, `format!` / page-sheet options | Local Office rendering, conversion, and formula recalculation runtime. |
| `present` / `plugin_manager` | `{files!}`, `{action!, ...}` | Turn-boundary artifact presentation and host plugin management. |

Opt-in families in the generated catalog (Stagehand browser, MCP resources, PTC/Cordis, LSP, session-query tools, persistent terminals, team boards, worktrees, workspace dependency discovery, and host action controls) follow the same readable host-history contract ([FS/image](https://github.com/deepseek-ai/deepseek-harness/tree/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-fs/src) · [str_replace_editor](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-str-replace-editor/src/index.ts) · [jobs](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/jobs/tool-jobs/src/index.ts) · [schedule](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/schedule/tool-schedule/src/index.ts) · [goal](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/goal/tool-goal/src/index.ts) · [standard preset](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/bundle/web-app/presets/standard.patch.yml)).

## 7. CLI & Plugin Controls, Scale & Error Guards

- Both CLI and in-chat `load` / `migrate` accept `--target-tools name,name` (to match a custom target roster, e.g., enabling Pi’s optional `grep`) and `--no-tool-rewrite` (to inspect raw source tool names during debugging).
- Project instructions and `.agents/skills` / `.pi/skills` / `.dsh/skills` load via the receiving client’s own discovery rules, while global plugins and API keys remain owned by the receiving machine.
- Malformed JSON tool arguments fail validation before any target session is published; tools without a target counterpart emit a paired history-only record and log the adaptation in `recovery.json` ([streaming rewriter](../src/migration/conversion/dialect.ts) · [1,000-turn probe](../benchmark/probes/native-commands-long.ts) · [regressions](../test/tool-dialects.test.ts)).

## 8. Codex CLI (`0.135.0`) & Codex Desktop

Codex stores OpenAI Responses API events: JSON function calls (`name`, string `arguments`, `call_id`), custom `apply_patch` payloads (`input`), and `session_meta.dynamic_tools` ([pinned protocol](https://github.com/openai/codex/blob/4daceea869704f9f35e0a3949fc34711ef978a4e/codex-rs/protocol/src/models.rs) · [Codex migration report](reports/codex-migration.md)):

| Source Call | Target Projection | Preserved Behavior |
| --- | --- | --- |
| Codex `exec_command({cmd, workdir?})` | Pi / DSH `bash` | Preserves command and working directory; yield/approval metadata stays historical. |
| Codex `apply_patch` (single `Add File`) | Pi / DSH `write` | Writes exact UTF-8 lines with trailing LF. |
| Codex `apply_patch` (`Update` / `Delete` / multi-file / move) | Native `bash` + transactional Node patch applier | Matches context, section headers, Unicode punctuation, and EOF anchors; preflights targets and writes move destinations before unlinking sources. |
| Pi / DSH `read`, `write`, `edit`, `grep`, `find`/`glob`, `bash` | Codex `exec_command` | Maps line-window reads (`sed`), UTF-8 writes, transactional Node edits, and `rg` searches into clean shell commands. |
| DSH `todo_write` | Readable checklist snapshot + handoff note | Carries active task state forward in context. |
| Codex interactive PTY handles, web tools, approvals, dynamic tools | Paired history-only tool records + `recovery.json` audit | Target session uses its own live runtime handles and permissions. |

For **Codex Desktop** code-mode wrappers (`exec`, `js`, `js_repl`), Capsule statically parses the JavaScript AST without ever running the script—extracting sequential or `Promise.all` literal `tools.exec_command({...})` calls and pairing `chunk_id` output frames into native `bash` history while archiving dynamic scripts safely ([parser](../src/harnesses/codex/shell-trace.ts) · [tests](../test/codex-shell-trace.test.ts)).

## 9. Claude Code (`2.1.332`) Wire Profile & Projections

Observed on macOS x64 Messages API traces, Claude Code’s default coding roster pairs `assistant` `tool_use` blocks with `user` `tool_result` blocks across `Read` (`file_path`, `offset`, `limit`, `pages`, `allow_large`), `Write` (`file_path`, `content`), `Edit` (`file_path`, `old_string`, `new_string`, `replace_all`), `Bash` (`command`, `timeout` in ms, `description`, `run_in_background`, `dangerouslyDisableSandbox`), `Skill` (`skill`, `args`), and `ToolSearch` (`query`, `max_results`), alongside agent/workflow coordination tools ([Claude migration report](reports/claude-code-migration.md)).

Cross-harness translation maps `Read`/`Write`/`Edit`, millisecond `Bash` timeouts, tab-numbered line windows, legacy sequential `MultiEdit` transactions, `LS`, `Grep` (`rg` content/count/files modes), `TodoWrite` snapshots, `.claude/skills`, and missing `CLAUDE.md` ↔ `AGENTS.md` instruction bridges without overwriting existing recipient files or executing historical commands.
