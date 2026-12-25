# Adding a harness to Capsule

[T3 Code](session-formats/t3code.md) reads database projections and delegates incoming sessions to the Claude Code or Codex receiver.

The [session format specifications](session-formats/README.md) describe what each host persists, displays and sends to its provider. Whenever you change session discovery, ambient block sanitization, tool dialect translation or host session projection in `src/`, verify and update the corresponding host specification in the same commit.

A source reader can ship before a native receiver. The four existing native receivers are Pi, DeepSeek Harness, Codex and Claude Code. Antigravity contributes discovery, capture, historical tool translation, a chat Skill and a separately verified workspace handoff. Active capture has its own SDK shell and checkpoint tests. Native Desktop receive remains gated on workspace registration and request-level continuation.

## Register the host

| File | Contract |
| --- | --- |
| `src/harnesses/catalog.ts` | Declare the identifier, display name, state-home override and default, app/binary names, setup mechanism and receiver status. `Harness` and `ReceiverHarness` derive from this catalog. |
| `src/harnesses/<name>/adapter.ts` | Implement `HarnessAdapter<'name'>`. The compiler requires discovery, streaming capture, identity checks, transport validation, conversation display policy, a tool dialect and an explicit value for each optional native capability. |
| `src/harnesses/tool-catalog.ts` | Declare source tool names and path-bearing argument fields. Supply a verified receiver roster only when the target exists. A new source can normalize historical calls into existing read, write, shell or search operations. |
| `src/harnesses/registry.ts` | Register the adapter once. A missing implementation or a mismatched adapter ID fails the TypeScript build. Discovery, capture, conversion, target lookup and the route test generator consume this registry. |
| `src/harnesses/<id>/integration.ts` and `install-registry.ts` | Register the host's setup option, default selection, doctor health field and installer. Skill hosts declare the files to install. Plugin hosts implement profile registration and a read-only health check. |

Read the current provider files in that directory for working examples. Per-host code may call existing native libraries, such as the Codex rollout reader or Pi worker. Keep the shared registry free of import-time effects. Opening databases, resolving credentials, running a host and changing its profile belong inside the relevant operations.

## Read a real session

1. Establish which host version wrote the data. Collect field names, wire types, branch and turn boundaries, workspace bindings and host-managed sidecars using a disposable session. Supply a separate fixture with invented contents. Keep real user messages, file paths, free-form database values, tokens and binary payloads out of the corpus.
2. Implement `files` as a directory iterator and `discover` against the native header or workspace index. Discovery receives canonical Git worktree roots. Return a completed checkpoint only when the host state machine proves closure. With `includeSkipped`, a known but incomplete candidate carries a human-readable reason.
3. Implement `parse` to write the native JSONL and canonical message stream to the private `CaptureSpool` directory. The bounded worker protocol returns file locations and small metadata. Preserve native order, error results and source timestamps. Correlate calls with results using native IDs or a proven unambiguous ordering. Validate referenced files and source stability before publishing a named ref.
4. Implement `sourceId` from authenticated capture metadata or native identity. Register the native format and its `validateSegment` in `src/json-admission.ts` for network and bundle admission. Reuse it in the adapter with `...nativeAdmission('name')`. Keep discovery and receiver dependencies out of the format reader. Declare whether stable capture depends on one log or external sidecars. The session-stat cache applies only to single-log captures. Declare stream admission if the host's logical order can straddle segment boundaries. Bind any native workspace or identity fields in `nativeHeader` so a supplied prompt view cannot replace them. The first segment contains the start of the log. Subsequent segments may start at any complete record. Older images can split a record, in which case the distribution reader reassembles the stream.
5. Define the projected chat surface. Use `visibleMessages` for known host envelopes, retain quoted examples and ordinary user XML, and keep unsuccessful or untranslatable tools in the historical tool lane. A target receives its own current tool registrations from its host.

## Prove each receiving capability

A receiver implements `project`, `sessionPath`, identity allocation and a Desktop publication strategy. A file-based host publishes a fresh native path. A plugin-managed host registers through its own live index. Staging, conflict checks and atomic file publication remain the restore engine's responsibility. Set `canReceive` only after exercising the host's native index, session-open operation, next request and tool continuation. While the receiver is gated, `requireReceiver` rejects it before the CLI captures a new source or submits a desktop import.

A chat Skill installation and a successful native resume are independent observations. Capture of an active caller needs its own `caller` implementation. It supplies native caller identity, a workspace-confirmed header, active-call evidence and a verified last-complete prefix. Hosts with ambiguous owner, pending writes, conflicting terminal states or no identifiable boundary must keep that capability disabled. List additional directories that identify a CLI installation in the catalog. The installer snapshots host presence before it creates directories. All selected Skill files, aliases and the shared launcher participate in one ownership transaction, so an independently edited Skill blocks the whole file update. Plugin installers retain their own profile lock and rollback semantics. Keep installer dependencies in the install registry so capture workers do not load them.

Tool mapping is deterministic. Validate the complete shape and path bindings of a historical invocation; retain the actual output and error status. If a source operation restricts an edit to a line window, binds a terminal ID, or changes artifact metadata, preserve its native record and report any unavailable receiver semantics. A model never executes during capture, projection or import.

## Run the contract and release gates

Add the synthetic source fixture and a native surface reader for each new writable target. The route suite takes the Cartesian product of `registeredHarnesses`. It checks a projected conversation for every writable receiver and a side-effect-free refusal for every unavailable one. A refusal is a separate test outcome, never a successful migration in the capability matrix.

- `bun run check` runs the type check and the portable regression corpus. `bun run test:corpus` runs the full configured corpus. Follow the incident protocol in [the regression vault](../test/regression-corpus/README.md).
- Run the complete suite with the pinned runtime builds on each release OS. The harness tests run via the repository's sandbox runner. Keep startup/list/continue oracles separate from synthetic round-trip assertions.
- Run `bun benchmark/capabilities/check.ts` and `bun scripts/check-public-paths.ts`. Rebuild the shipped libraries through the project build procedure, check their bytes and bind new claims to the source and evidence that produced them. The [capability matrix](MIGRATION-MATRIX.md) records the tested scope.

The Antigravity adapter demonstrates how a native source and a workspace handoff can ship independently of a native receiver. Its Desktop transcript and documented hooks provide evidence for extracting dialogue and converting a subset of historical tools. They do not establish the protocol for creating a native SQLite/protobuf trajectory and indexing it in a running Desktop instance. A receiver requires that additional contract plus an actual reopen-and-continue experiment. [Google Antigravity hooks](https://antigravity.google/docs/hooks)


### Antigravity workspace handoff

Open an existing project and attach a trusted capsule. This also works with a local image ref.

```bash
cap load reviewer.capsule --to antigravity --attach . --json
```

The receipt identifies the project, the files installed and a `contextRule`. Open the project in Antigravity and start a conversation. The new chat loads the excerpt as an always-on project rule. The rule contains excerpts from up to six recent user and assistant messages, each limited to 1,200 UTF-16 code units. The source archive retains the full history. The attachment also installs captured skill packages under `.agents/skills/`, copies captured `.agents/rules/*.md` with their activation settings and translates project instruction files into namespaced, always-on rules. To include an existing modular rules directory or `GEMINI.md` when saving a shared workflow with `-w none`, select those paths with `-I` (`--include`). [Google’s rule discovery and activation modes](https://antigravity.google/docs/rules/) · [Workspace skills](https://antigravity.google/docs/skills/)

Capsule stages only these resources. Existing file conflicts abort the overlay before any changes. Use `--on-conflict backup` to keep replaced files under the receipt directory. The result has `mode: workspace-attach`; the operation creates no Desktop conversation ID and never edits Antigravity’s private session databases.

Source capture requires a matching workspace index and a complete full transcript on an admitted, closed checkpoint. Supported step-linked outputs are verified against their external files. Media, ambiguous tool pairings and CHECKPOINT records with unknown replacement semantics currently stop capture. Real native source continuation and cross-host results are recorded in the [capability matrix](MIGRATION-MATRIX.md).
