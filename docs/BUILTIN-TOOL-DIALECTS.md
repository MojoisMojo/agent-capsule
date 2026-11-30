# Built-in tool dialects

This specification binds Pi `1.5.2` at `90ed3e3b14b58c48193a467e4d5af035570ce56d` and DeepSeek Harness `0.2.2-rc.3` at `39163dd30f703a79079e2d2446545cff3c453738`. A migrated history is translated into the receiving harness's native vocabulary. The image retains its immutable source-native records. Conversion parses and writes local records without model requests or tool execution. [Translator](../src/tool-dialects.ts) · [Streaming conversion](../src/dialect-stream.ts)

## Native tool rosters

Pi's default `createCodingTools()` installs `read`, `bash`, `edit` and `write`. `grep`, `find`, `ls` and `powershell` are native optional tools exposed by `createAllTools()`. A benchmark or extension that enables these optional tools records its actual active roster. `find` uses the packaged/discovered `fd` implementation, and `grep` uses ripgrep. [Pi tool factories](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/index.ts)

DSH composes tool plugins through a preset/profile. Its base and standard preset select `read`, `write`, `edit`, search, shell, task and host-control plugins. `read_image` is conditional on an attachment service. `working_directory` is supplied by the base bundle. The pinned base and standard preset set `applyPatch: false`; enabling that filesystem option registers `apply_patch`. `str_replace_editor` is a separate optional plugin. POSIX profiles select `bash`, while Windows profiles select `pwsh`. Persistent-shell replacements can reuse those same names with a different state contract. [Base composition](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/bundle/base/cordis.patch.yml) · [Standard preset](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/bundle/web-app/presets/standard.patch.yml) · [Filesystem registration](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-fs/src/index.ts)

An explicit runtime builtin marker takes precedence when identifying historical calls. For older records, declaration matching checks the builtin name, allowed parameter fields, nested types/properties/items/unions and, when present, the complete required-field set. A custom `read` with `path` plus a required `query`, or a `todo_write` whose array items use `id` instead of `content`, stays custom history. Headers that omit required metadata retain the older structural fallback for compatible shapes. Descriptions and configuration-dependent value constraints do not establish tool identity. Overrides with the same structural schema require the runtime marker for an exact distinction. The receiving runtime's actual advertised roster controls which native tool can be emitted.

The pinned upstream `collectToolCatalog()` boots every shipped tool package and yields 77 actual declarations across 75 names. Agent Capsule stores 79 structural signatures, including the browser-tab tool's top-level union branches, in the [generated catalog](../src/tool-dialects-catalog.ts). Its full catalog SHA-256 is checked by a Node.js 24 oracle test. Source-controlled variants cover `subagent_fork`, model/preset selection, filesystem/shell escalation and timed questions. Every harvested declaration has a positive classification test and a same-name custom required-field negative test. [Upstream registry collector](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/scripts/gen-tool-catalog.ts) · [Catalog oracle and collision tests](../test/tool-dialects.test.ts)

## Deterministic contracts

| Contract | Translation | Observable state |
| --- | --- | --- |
| Semantic mapping | Translate known argument shapes into active native tools, normalize recognized result layouts and preserve source notices | Names, parameters, visible text, error status and audit |
| Stateful folding | Fold source-native snapshots and reset events into a target-visible state record | Latest effective Todo list and its statuses |
| Host-specific history | Retain a readable completed invocation/result and audit unavailable host capabilities | Historical facts and suggested current native primitives |

The single-call API returns a `BuiltinCallMapping`, with target `calls`, a lightweight result descriptor, audit entries and optional readable context. The result API consumes one source result and can provide a target `isError` correction. Both are synchronous and deterministic. The streaming coordinator maintains call-ID correspondence, consumes each result and emits the native target lifecycle. [API and regression tests](../src/tool-dialects.ts) · [Tests](../test/tool-dialects.test.ts)

## File and search parameters

An exclamation mark marks a required parameter. File paths resolve against the current session working directory unless the selected backend requires absolute paths.

| Operation | Pi native parameters | DSH native parameters | Imported target operation |
| --- | --- | --- | --- |
| Text read | `read` with `path!`, `offset?`, `limit?` | `read` with `file_path!`, `offset?`, `limit?` | Native `read`, with the path field renamed |
| Full write | `write` with `path!`, `content!` | `write` with `file_path!`, `content!` | Native `write`, preserving complete content |
| Targeted edit | `edit` with `path!`, `edits!` array of `{oldText!,newText!}` | `edit` with `file_path!`, `old_string!`, `new_string!`, `replace_all?` | Native `bash` with the pinned edit transaction for the source dialect |
| Content search | `grep` with `pattern!`, `path?`, `glob?`, `ignoreCase?`, `literal?`, `context?`, `limit?` | `grep` with `pattern!`, `path?`, `include?` | Active `grep`, or quoted native `bash`/ripgrep for Pi's default roster |
| Path discovery | `find` with `pattern!`, `path?`, `limit?` | `glob` with `pattern!`, `path?` | Active `glob`/`find`, or native `bash`/ripgrep |
| Directory listing | `ls` with `path?`, `limit?` | Shell listing or optional `str_replace_editor view` | Native `bash` listing with explicit source pagination audit |

Pi's current edit schema is an array. Its argument preparation also accepts older top-level `oldText/newText`, a single edit object and a JSON-encoded edits array. Translation canonicalizes those accepted spellings. Matching text requires nonzero length and can contain only whitespace; the native matching algorithm still determines uniqueness. DSH requires nonempty `old_string` and a changed replacement. `new_string: ""` deletes the matched region. Optional DSH escalation fields are source history, and importing them grants no receiving-host approval. [Pi edit schema and preparation](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/edit.ts) · [DSH edit schema](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-fs/src/edit.ts)

Both text readers use a 1-based starting offset and a line count. Pi's schema accepts numeric windows, with its execution supporting additional array-slice behaviors. The shared native-read mapping uses positive integer windows. DSH defaults to offset 1 and a maximum/default 2000 lines, rejects non-positive/fractional windows and rejects a requested limit above its configured maximum. A Pi request above 2000 uses the target cap, with its complete captured source result retained and the cap change audited. [Pi read](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/read.ts) · [DSH read](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-fs/src/read.ts)

Pi grep respects ignore rules, includes hidden files, defaults to 100 matches, supports surrounding context and clips line previews to 500 characters. DSH grep accepts one positive `include` glob, defaults to 250 inline matches and 2000-byte line previews, and groups results by file. Literal Pi patterns are regex-escaped, and case-insensitive patterns use a scoped `(?i:...)` expression. Source context, clipping and result-cap facts remain readable when the target schema has its own policy. [Pi grep](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/grep.ts) · [DSH grep](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-fs-search/src/grep.ts)

Pi find respects ignore rules, uses fd smart-case matching and defaults to 1000 results. DSH glob includes hidden and ignored files, excludes VCS stores, orders by modification time and defaults to 100 inline results. The history records the source order and retained-page facts. The handoff names the receiving search policy, so a new search follows its own current results. Pi ls includes dotfiles and defaults to 500 entries. [Pi find](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/find.ts) · [Pi ls](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/ls.ts) · [DSH glob](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-fs-search/src/glob.ts)

## Edit fidelity and transaction representation

Pi matches every edit against the original file, checks uniqueness and overlap, then applies simultaneous replacements. A replacement that introduces another edit's search text demonstrates why sequential target edits differ. Pi also supports NFKC/quote/dash/space fuzzy matching, preserves a BOM, and preserves untouched mixed line endings. Its portable transaction reuses those pinned MIT matching functions. [Pi matching implementation](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/edit-diff.ts) · [Portable Pi transaction](../src/tool-dialects-edit.ts)

DSH literal editing uses a fatal UTF-8 decoder, rejects binary NUL, normalizes CRLF, performs either one unique match or all matches, and restores the majority line-ending style detected in the first 4096 characters. Its decoder removes a UTF-8 BOM. The portable DSH transaction preserves these byte-level rules. [DSH fs-local edit](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/fs-local/src/fsio.ts) · [Portable DSH transaction](../src/tool-dialects-dsh-edit.ts)

Each imported edit is represented by one target-native `bash` call. The fixed Node program receives JSON in a separately shell-quoted argv element. It checks descriptor/path identity, size, mtime and ctime, stages a complete replacement, restores its exact regular permission bits with `chmod` independently of umask, then renames it. Invalid matching or concurrent source changes leave the source mutation unpublished. Node.js on the receiving tool shell's PATH is the execution dependency for repeating the imported transaction. New model calls continue to use the receiving harness's advertised `edit` schema. Migration writes the historical representation without executing it.

The oracle regressions execute the real Pi edit tool and DSH `readForEdit/applyLiteralEdit/restoreLineEndings` against the same fixture bytes. They cover dependent simultaneous replacements, fuzzy matching, mixed CRLF, BOM, Unicode, duplicates/overlap, invalid UTF-8, source mutation, mode preservation and filenames containing shell syntax. Test programs run within srt. [Oracle regressions](../test/tool-dialects.test.ts)

## Return layouts and errors

| Tool | Pi model-facing result | DSH model-facing result | Translation rule |
| --- | --- | --- | --- |
| Read | Raw text, plus square-bracket continuation/truncation notices | `<path>`/`<type>`/`<content>` envelope, `N: text` lines and continuation/EOF footer | Decode recognized DSH numbering, number Pi text with the captured offset, retain notices and preserve unfamiliar formats |
| Write | `Successfully wrote to PATH` | File envelope with `Created file` or `Updated file` | Retain source operation text with an imported-success label, preserving whether source metadata knows create/update |
| Edit | Count of replaced blocks, with diff/patch details | Literal replacement confirmation and applied diff metadata | Keep completed source edit output, explicitly label its historical provenance under the native-shell transaction |
| Grep | `path:N: match`, context as `path-N- context` | Count header, per-file groups and `Line N: match` | Rewrite recognized grouped DSH matches into path/line form, retain Pi coordinate grammar and source clipping notices explicitly |
| Glob/find | One path per line plus retained-page notices | Paths plus modification-order/sample/spill notices | Preserve visible order, paths and source notices |
| Bash | Combined stdout/stderr, tail clipping, exit text | stdout, optional `[stderr]`, timeout/signal/exit markers and spill locators | Preserve output provenance and convert an unambiguous non-zero exit error envelope |

Pi read and bash normally cap visible output at 2000 lines or 50KiB. DSH read defaults to 2000 lines, 50KiB and 2000 characters per displayed line. DSH's read text is line-numbered presentation, and its native `meta` also retains structured lines. Pi read's `details.truncation` supplies a reliable boundary between content and tool-generated notices. Unrecognized envelopes remain intact and produce audit entries. Historical clipping is retained without inventing missing content. [Pi truncation](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/truncate.ts) · [DSH read renderer](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-fs/src/read-render.ts)

Pi reports a non-zero foreground shell exit as `isError: true` with `Command exited with code N`. DSH preserves the exit status in its result and normally returns `isError: false` with `[exit code: N]`, reserving tool errors for infrastructure failures. The result translator adjusts that flag for recognized foreground exits while preserving the original body. Filesystem and schema failures retain their original reason in explicitly imported failure text. [Pi shell result](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/bash.ts) · [DSH shell renderer](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/shell/tool-bash/src/render.ts)

## Shell and working-directory state

| Surface | Parameters and units | State contract |
| --- | --- | --- |
| Pi bash | `command!`, optional `timeout` in seconds | Fresh shell at the active workspace, no default tool timeout |
| DSH bash | `description!`, `command!`, optional `timeoutMs`, `workdir`, `run_in_background`, advertised escalation fields | Fresh foreground shell or host-owned job, configured timeout/default/cap |
| Pi powershell | Native optional PowerShell tool | Receiving PowerShell executable and platform policy |
| DSH pwsh | `description!`, `command!`, `timeoutMs?`, `workdir?`, optional background/escalation fields | Windows/persistent-shell composition controls activation |
| DSH working_directory | Optional `cd` | Changes the session workspace, existing processes retain their directories |

Seconds and milliseconds convert deterministically. A DSH workdir becomes a quoted `cd` followed by immediate exit on failure, then the original command. This prevents a failed directory change from running later shell branches in the wrong directory. Background jobs, persistent shell variables, cancellation ownership and approval caches belong to the source host. Their completed history is readable, with explicit audit and target-native foreground alternatives. [Pi bash](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/tools/bash.ts) · [DSH bash](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/shell/tool-bash/src/index.ts) · [DSH working directory](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/session/tool-working-directory/src/index.ts)

PowerShell and persistent-shell trajectories use the host-specific history contract. Their receiving executable, session lifetime and state ownership are recorded independently from foreground POSIX bash.

Before translating a path, the importer applies the pinned source syntax, including Pi's `@` prefix, `file://` URLs and Unicode spaces, then maps the captured workspace/resource roots. Home-relative paths use the captured source-home binding. A missing binding or a source-home file outside those captured roots becomes readable audited history; the importer never substitutes the receiving user's home. [Path normalization and relocation](../src/tool-paths.ts)

## Task state and source-host capabilities

DSH exposes `todo_write({todos:[{content,status}]})`. Status values are `pending`, `in_progress` and `completed`. Content is trimmed, nonempty and unique. The preset controls whether several items may be in progress. Successful calls append `todo/write` whole-list snapshots. The current `todos` projection is last-write-wins until a subsequent `turn/start` resets it to null. `turn/end` retains the completed list. [Todo plugin and projection](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/todo/tool-todo/src/index.ts)

The streaming importer folds native snapshots and resets in order, preserves the latest effective task state in target-visible context, and rewrites historical Todo calls into readable completed snapshots. Importing a Pi session into DSH creates valid native lifecycle events and supplies current state separately from claims that a historical DSH tool actually ran.

The following DSH tools carry host state or a distinct service seam. Their source schemas remain authoritative for historical interpretation. The receiving history includes the completed record and an explicit unavailable-capability audit when that service is absent.

| Source-native tool | Parameter contract | Source state and target alternative |
| --- | --- | --- |
| `read_image` | `file_path!` | Attachment IDs, media limits and model modalities, with a fresh receiving image read when supported |
| `apply_patch` | `input!`, optional advertised escalation | Multi-file add/update/delete/move patch grammar, with fresh target read/edit/write/bash operations |
| `str_replace_editor` | `command!`, absolute `path!`, `file_text?`, `insert_line?`, `new_str?`, `old_str?`, `view_range?` | Optional legacy editor, `view_range` uses inclusive 1-based endpoints and `-1` for EOF, `insert_line` is a 0-based insertion boundary |
| `skill` | Exact `name!` | Skill registry discovery, prompt activation and receiving loader precedence |
| `job_list` | Empty object | Host job registry, inspect the receiving process set |
| `job_output` | `job_id!`, `wait?`, `timeout_ms?` | Consuming output cursor and spill references, inspect/restart through receiving shell |
| `job_kill` | `job_id!`, `reason?` | Source-owned process cancellation, inspect receiving process ownership |
| `schedule_create` | `title!`, `prompt!`, `rrule!`, `target!` | Host scheduler and captured destination settings |
| `schedule_list` | `active?`, `limit?`, `offset?` | Host-wide paginated tasks |
| `schedule_view` | `id!` | Host task identity |
| `schedule_edit` | `id!`, `action!` as update/delete, optional task fields and `expectedUpdatedAt` | Optimistic host task revision |
| `get_goal` | Empty object | Host goal state |
| `create_goal` | `objective!`, `max_goal_rounds?` | Direct-human authorization and continuation policy |
| `update_goal` | `goal_id!`, `revision!`, `action!`, optional objective/budget/block reason | Versioned host goal transition |
| `ask_user_question` | `questions!` with IDs, text and optional choices | Pending human interaction through receiving UI |
| `exit_plan_mode` | `plan!` | Host approval and mode state |
| `subagent`, `subagent_fork` | `description!`, `prompt!`, optional child name/cwd/preset/model route | Source agent tree, inherited context and provider selection |
| `list_subagent_models` | Optional `provider`, `model` | Receiving provider/model catalog |
| `send_message`, `interrupt_agent` | Agent identity and message for send | Live source tree ownership |
| `list_agents`, `wait_agent` | Empty object or `timeout_ms?` for wait | Runtime mailbox and task state |
| `workflow` | `script!`, `meta!`, optional args/background | Workflow engine and source subagent policy |
| `web_search`, `web_fetch` | `queries!` or `url!` | Search account/provider, network policy and trusted fetch processing |
| `office_render` | `input!`, optional pages/sheet/range/dpi | Office renderer and attachment artifacts |
| `office_convert`, `office_recalculate` | `input!`, `format!`, optional worksheet selection for conversion | Receiving conversion/recalculation runtime |
| `present` | `files!` with paths and descriptions | Deliverable publication at a host turn boundary |
| `plugin_manager` | `action!`, operation-specific profile/package/approval fields | Host-wide installation and approval state |

[Filesystem and image tools](https://github.com/deepseek-ai/deepseek-harness/tree/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-fs/src) · [String editor](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/fs/tool-str-replace-editor/src/index.ts) · [Jobs](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/jobs/tool-jobs/src/index.ts) · [Schedule](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/schedule/tool-schedule/src/index.ts) · [Goal](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/goal/tool-goal/src/index.ts) · [Standard preset plugin roster](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/bundle/web-app/presets/standard.patch.yml)

The generated catalog also identifies opt-in host families such as browser/Stagehand, MCP resources, PTC and Cordis execution, LSP, session-query tools, persistent terminals, team task boards, worktrees, workspace dependency discovery and host action/plugin controls. Their complete field contracts and registering source files are recorded in that catalog. They follow the readable host-history contract when no target-native counterpart is available.

## Native command and resource boundaries

`/cap load` imports into the harness receiving the command. `/cap migrate` accepts `--target pi|dsh` to prepare another harness. Both `load` and `migrate`, including the standalone CLI forms, accept `--target-tools name,name` and `--no-tool-rewrite`; the latter preserves source tool spelling for dialect debugging. Native commands obtain the active registry and validate explicitly selected names when importing into their own host. Preparing another harness uses the supplied or default target roster. Pi's standalone default is its four-tool coding roster, so optional tools must be selected for a matching target profile.

Pi capture records the actual selected model even when the SDK has not written a model-change entry. When a newly imported DSH session has no effective request header, native activation resolves its actual target tools/system prompt and prepares its model route through public SDK APIs, then commits a closed local checkpoint turn. It does not dispatch inference. The session can immediately be saved again through `/cap save`.

Workspace instructions and project-local skills use the receiving loader's discovery rules. Saved `resources/` files are restored as data. The complex five-skill benchmark explicitly configures `recovery.resources/skills` through each public resource loader and verifies project/resource precedence. Native `/cap load` recreates the workspace services and does not add arbitrary restored resource roots to the loader. Global extensions, skill registrations and model accounts remain receiving-installation configuration.

The 1,000-round native command probe covers four directions with 1,001 historical built-in read calls per source and immediate recapture through the built extension/plugin entries. It checks target call schemas, strict DSH native logs, inference counters and a 768MiB process-tree RSS watchdog. Pi's SDK retains entries and materializes projection arrays; DSH retains immutable event/surface arrays and accepts an event array at Agent creation. Those host boundaries are O(n) in history. Agent Capsule's CAS/Spool and cross-harness rewriting process records incrementally between them. [Probe](../benchmark/probes/native-commands-long.ts)

## Streaming and audit invariants

The rewriter processes one projected message/result at a time. Its pending-call map stores active call correspondence and lightweight descriptors, and source output bodies are consumed from the disk spool. It emits target tool arguments before results, carries target-native error flags and aligns replay-envelope blocks with rewritten assistant content. JSON property order is retained for existing prompt/tool-schema properties. The recovery report records the host switch, receiving workspace and tool correspondence. The receiving host supplies its current tool schemas on the next request.

Malformed argument JSON fails before target publication. When a tool has no receiving equivalent, its source-native archive retains the original arguments and result. The target gets a paired history-only tool invocation with empty arguments and a short result in the tool timeline. The recovery report records the reason. Negative regressions cover malformed argument JSON, unknown high-risk host operations and unrecognized result envelopes. [Streaming implementation](../src/dialect-stream.ts) · [Dialect regressions](../test/tool-dialects.test.ts)

## Codex CLI 0.135.0

The official executable emits Responses API history. A JSON function invocation has a string-valued `arguments`, a name and a `call_id`. A custom `apply_patch` invocation carries its complete LF-delimited patch in `input`. Each result refers to the original call ID. An explicit namespace qualifies a function name before dialect matching. Dynamic tools come from `session_meta.dynamic_tools`. [Pinned protocol](https://github.com/openai/codex/blob/4daceea869704f9f35e0a3949fc34711ef978a4e/codex-rs/protocol/src/models.rs)

| Source contract | Receiving history | Preserved semantics |
| --- | --- | --- |
| Codex `exec_command({cmd,workdir?})` | Pi `bash({command})` or DSH `bash({command,description,workdir?})` | The command and working directory survive. Yield intervals, output caps and source permission requests are historical attributes. |
| Codex `apply_patch`, a single Add File | Pi `write({path,content})` or DSH `write({file_path,content})` | Each payload line appends one LF, including the final added line. |
| Codex `apply_patch`, Update File or multiple file operations | Native `bash` running Node, projected from parsed patch chunks | Matches ordered context, section anchors, trailing whitespace, Unicode punctuation and end-of-file anchors. Preflights update contexts and readable deletion targets, then applies operations in source order. A move writes the destination before unlinking the source. |
| Codex `apply_patch`, Delete File | Native `bash` with the same Node patch interpreter | Preserves ordered deletion and one aggregate result for the entire patch. |
| Pi / DSH `read`, `write` | Codex `exec_command` | A 1-based line range uses sed. A complete write creates parent directories and writes literal UTF-8 through Node. |
| Pi / DSH `edit`, `grep`, `find` / `glob`, `bash` | Codex `exec_command` | Source-specific replacement transactions, search commands and shell cwd come from the existing Pi / DSH translators. The receiver supplies Node and ripgrep for histories that reference them. |
| DSH `todo_write` | Readable task snapshot and handoff | Active progress survives as context. |
| Codex terminal handles, interactive shell options, goals, approvals, web tools and unregistered dynamic tools | Paired historical tool records, archived source-native record, change in recovery report | The receiver uses its own runtime handles, service permissions and tool definitions. |

Each parsed Codex patch retains one call ID, one target invocation and one original aggregate result. Workspace paths in that result follow normal relocation. If an ordered write fails, its predecessors can have completed. The recovery report records the uncertainty for individual files. The parser accepts literal `<<EOF`, `<<'EOF'` and `<<"EOF"` wrappers. An explicit Codex environment ID stays in readable source history until the receiver rebinds it. A syntactically invalid successful call prevents publication. A failed source operation with schema-invalid arguments can travel as a readable failure with the originating record. [Implementation and real resume experiment](reports/codex-migration.md)

### Codex Desktop code-mode tools

Desktop's `exec`, `js` and `js_repl` can wrap a shell invocation inside JavaScript. The importer parses the whole program locally. It recognizes literal `tools.exec_command({cmd, workdir, ...})` calls printed in order with `text`, `nodeRepl.write` or `console.log`. It also recognizes ordered `Promise.all` results and a local constant printed immediately after its assignment. Each recognized call becomes a historical `bash` or `Bash` invocation in the receiving host. A dynamic expression, branch or additional side effect leaves the whole wrapper in the source archive. Import never executes the script. [Parser](../src/codex-shell-trace.ts)

For JSONL or JSON-array results containing `chunk_id`, each frame contributes its `output` and exit status. A single invocation can have several output frames. For multiple invocations, the importer pairs one frame per call when their counts match. An ambiguous batch gets a short archive reference. User-visible assistant text stays independent of the tool timeline. [Regression cases](../test/codex-shell-trace.test.ts)

## Claude Code 2.1.332 wire observations

The official macOS x64 CLI registered the following common coding tools in the first Messages request of the measured default profile. The receiver obtains the actual enabled list from its own configuration. Tool and result IDs are paired across assistant tool_use and user tool_result blocks.

| Tool | Required input | Other declared fields | Observation |
|---|---|---|---|
| Read | file_path | offset, limit, pages, allow_large | A native text read returned line-prefixed content and loaded the applicable nested project instruction. |
| Write | file_path, content | — | In-place and relocated tools wrote identical bytes and returned their results on the next HTTP call. |
| Edit | file_path, old_string, new_string | replace_all | Schema captured from the request. |
| Bash | command | timeout, description, run_in_background, dangerouslyDisableSandbox | Schema captured from the request. Host permissions apply to execution. |
| Skill | skill | args | The skill description and command name were visible before invocation. |
| ToolSearch | query | max_results | Default profile also advertised deferred tool discovery. |

The same default request listed Agent, ListAgents, ReportFindings, ScheduleWakeup, Workflow and DeferredToolPlaceholder. The controlled Read/Write profile advertised exactly two tools. Parameter declarations and successful executions are recorded independently. [Claude persistence and native request comparison](reports/claude-code-migration.md)

### Claude Code cross-harness projections

Claude Read and Write use `file_path`. Edit uses `old_string`, `new_string` and optional `replace_all`. Bash timeout is in milliseconds. Foreground execution is projected into the receiving shell contract. A historical background or privilege-dependent call is recorded in the handoff. Marked line windows use the observed Claude line-number/tab format. Unrecognized windows retain source text. Pi compound edits and Codex compound patches keep their existing ordered/transactional semantics through a target Bash representation. Historical tool entries do not execute during conversion.

The target tool roster comes from its own installation. On the measured CLI, ToolSearch exposed additional task tools on a later request. A successful legacy TodoWrite snapshot contributes task state only after its matching native result. Project instruction bridging copies a missing CLAUDE.md or AGENTS.md without overwriting receiver instructions. The captured Claude skill root is .claude/skills.

Legacy MultiEdit history uses a single ordered literal-replacement transaction in the target shell. The transform retains the grouped result ID and checks each sequential match before replacing the file. The synthetic regression includes dependent edits and a missing later match. The pinned native coding profile exercised Edit. Basic historical LS maps to a shell listing. Grep preserves the requested content, count or files-with-matches mode through ripgrep. Source-only filtering and clipping options retain their original record and are marked in the handoff.
