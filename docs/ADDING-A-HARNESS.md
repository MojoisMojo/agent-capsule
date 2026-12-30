# Adding a harness to Capsule

Read the [source map](ARCHITECTURE.md) first. Decide whether the change reads a source, writes a session, registers it with a live host or installs an integration. Each capability needs its own evidence.

Keep each host's wire format, compaction, fork and revert semantics in [session formats](session-formats/README.md). Update the corresponding specification in the same commit when changing discovery, sanitization, projection or tool translation. For a new host, link its specification from that index, register its filename in [the format checker](../scripts/check-session-format-docs.ts) and update [compatibility data](../compatibility.json).

## Register the host

| File | Contract |
| --- | --- |
| `src/harnesses/catalog.ts` | Declare the identifier, display name, state-home override and default, app/binary names, setup mechanism and receiver status. `Harness` and `ReceiverHarness` derive from this catalog. |
| `src/harnesses/<name>/adapter.ts` | Implement [`HarnessAdapter`](../src/harnesses/types.ts). Make the source identity, capture mode, display policy and tool dialect explicit. Use `caller: null` when active capture is unavailable and `receiver: null` for a source-only host. |
| `src/harnesses/tool-catalog.ts` | Declare source tool names and path-bearing argument fields. Supply a verified receiver roster only when the target exists. A new source can normalize historical calls into existing read, write, shell or search operations. |
| `src/harnesses/registry.ts` | Register the adapter once. A missing implementation or a mismatched adapter ID fails the TypeScript build. Migration discovery, capture, conversion, target lookup and the route test generator consume this registry. |
| `src/history/native-files.ts` | If History also reads this harness through its native home, bind the same file iterator here and in the adapter. Keep the iterator independent of the adapter registry. [History clients](../src/history/clients.ts) declare local and SSH access separately. |
| `src/harnesses/<id>/integration.ts` and `install-registry.ts` | Register the host's setup option, default selection, doctor health field and installer. Skill hosts declare the files to install. Plugin hosts implement profile registration and a read-only health check. |

Read the current provider files in that directory for working examples. Per-host code may call existing native libraries, such as the Codex rollout reader or Pi worker. Keep the shared registry free of import-time effects. Opening databases, resolving credentials, running a host and changing its profile belong inside the relevant operations.

## Implement a source

1. Establish which host version wrote the data. Collect field names, wire types, branch and turn boundaries, workspace bindings and host-managed sidecars using a disposable session. Supply a separate fixture with invented contents. Keep real user messages, file paths, free-form database values, tokens and binary payloads out of the corpus.
2. Implement `files` as an iterator of paths or `IndexedSession` entries and `discover` against the native header or workspace index. For multiple sessions in one database, retain the selected `SessionRecord` and recheck its identity and revision in `assertRecord`. Use `assertSourceCurrent` if a backend can move without changing the old file. Discovery receives canonical Git worktree roots. Return a completed checkpoint only when the host state machine proves closure. With `includeSkipped`, a known but incomplete candidate carries a human-readable reason.
3. Implement `parse` to write the native JSONL and canonical message stream to the private `CaptureSpool` directory. The bounded worker protocol returns file locations and small metadata. Preserve native order, error results and source timestamps. Correlate calls with results using native IDs or a proven unambiguous ordering. Validate referenced files and source stability before publishing a named ref.
4. Implement `sourceId` from authenticated capture metadata or native identity. Register the native format and its `validateSegment` in `src/harnesses/formats.ts` for network and bundle admission. Reuse it in the adapter with `...nativeAdmission('name')`. Keep discovery and receiver dependencies out of the format reader. Declare whether stable capture depends on one log or external sidecars. The session-stat cache applies only to single-log captures. Declare stream admission if the host's logical order can straddle segment boundaries. Bind any native workspace or identity fields in `nativeHeader` so a supplied prompt view cannot replace them. The first segment contains the start of the log. Subsequent segments may start at any complete record. Older images can split a record, in which case the distribution reader reassembles the stream.
5. Define the projected chat surface. Use `visibleMessages` for known host envelopes, retain quoted examples and ordinary user XML, and keep unsuccessful or untranslatable tools in the historical tool lane. A target receives its own current tool registrations from its host.

## Prove each receiving capability

For direct receivers implement [`NativeReceiver`](../src/harnesses/types.ts). The [restore engine](../src/image.ts) owns staging, conflicts, publication and rollback.

1. Allocate and validate target identity with `newId` and `useId`. Choose a relative `sessionPath` and a `desktop` strategy. Check the file or plugin receipt independently of the workspace write.
2. For same-host Native replay, implement `replay(input)`. Each `input.rows()` starts at the header. Keep the source ID, target ID, image ID and selected leaf distinct. See [Pi](../src/harnesses/pi/adapter.ts) and [DSH](../src/harnesses/dsh/adapter.ts). [Codex ancestry](../src/harnesses/codex/restore.ts) needs its own verified dependencies.
3. Implement `project(input)` for the [View conversion path](../src/migration/conversion/stream.ts). [Pi Roam](../src/harnesses/pi-roam/receiver.ts) sets `replay: null` and always projects text. A queued job can still be awaiting registration. [T3 Code](../src/harnesses/t3code/target.ts) uses `receiver.via` to select a Codex or Claude Code provider. Test the provider receipt and the T3 project outcome separately.
4. Declare `canReceive` only for a verified route. Exercise session discovery, open, the next request and tool continuation before claiming native fidelity. For a source-only host, test that `requireReceiver` rejects an unsupported target before publication.

A chat Skill installation and a successful native resume are independent observations. Capture of an active caller needs its own `caller` implementation. It supplies native caller identity, a workspace-confirmed header, active-call evidence and a verified last-complete prefix. Hosts with ambiguous owner, pending writes, conflicting terminal states or no identifiable boundary must keep that capability disabled. List additional directories that identify a CLI installation in the catalog. The installer snapshots host presence before it creates directories. All selected Skill files, aliases and the shared launcher participate in one ownership transaction, so an independently edited Skill blocks the whole file update. Plugin installers retain their own profile lock and rollback semantics. Keep installer dependencies in the install registry so capture workers do not load them.

Tool mapping is deterministic. Validate the complete shape and path bindings of a historical invocation; retain the actual output and error status. If a source operation restricts an edit to a line window, binds a terminal ID, or changes artifact metadata, preserve its native record and report any unavailable receiver semantics. A model never executes during capture, projection or import.

## Run the contract and release gates

Add the synthetic source fixture and a native surface reader for each new writable target. The route suite takes the Cartesian product of `registeredHarnesses`. It checks a projected conversation for every writable receiver and a side-effect-free refusal for every unavailable one. A refusal is a separate test outcome, never a successful migration in the capability matrix.

- Run `bun run check:static` and `bun run test:unit` on every development platform. Add in-memory [replay cases](../test/native-replay.test.ts) for identity changes and invalid selections.
- On Linux or macOS run `bun run check` for the sandboxed [route matrix](../test/chat-surface-matrix.test.ts) and `bun run test:corpus` with native tools configured. Follow the [regression guide](../test/regression-corpus/README.md) and [platform setup](../CONTRIBUTING.md).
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
