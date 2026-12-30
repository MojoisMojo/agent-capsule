# Agent Capsule architecture

Start with a handoff from Codex to Pi. The user wants to continue a task, possibly on another machine. Capsule captures a session and the selected project material, publishes an immutable snapshot, then writes a session that Pi can open. The source and target can be offline at different times.

## What persists

```text
mutable ref ──► image ID ──► Image v1
                            ├── native[]         ordered object IDs for the source records
                            ├── view             header, model and ordered message IDs
                            ├── workspace        project tree
                            └── optional         resources, Git state, artifacts, parent
```

- A **harness** owns a session format and the rules for opening a session. A [session snapshot](../src/session-plane.ts) binds one harness, its Native records, its View and an optional selected leaf at capture time.
- **Native** retains the source representation allowed by the capture policy. Redaction and selection can change it. Reassemble [chunks](../src/native-objects.ts) in manifest order before decoding older images. Chunk boundaries have no turn or handoff meaning.
- The **View** is the portable context captured from that session. It acts as an intermediate representation (IR) for conversion. A host's displayed history, the View and the next model request can differ. Verify each claim separately against the [session format specifications](session-formats/README.md).
- The **workspace** includes selected files and project resources such as Skills. [Capture options](../src/save-options.ts) independently control chat, workspace, skills and paths. A [collection](../src/types.ts) orders several images sharing a workspace snapshot. Each member keeps its own session identity.
- A **conversation** can span several hosts in the user's workflow. [Image v1](CAPSULE-IMAGE-V1.md) records individual snapshots. A ref can move. A parent image, a native leaf and a host session ID each express a different relationship. The format has no global conversation log or per-host resume cursor.

## Trace one operation

| Step | Start here | Decision to preserve |
| --- | --- | --- |
| Select | [CLI](../src/cli.ts), [chat command](../integrations/chat-command.ts), [filesystem worker](../src/native-operations.ts) | Parse flags at the entry point. Keep the selected discovery record for the final source check. |
| Save | [saveSelection](../src/operations/save.ts), [image orchestration](../src/image.ts), [workspace capture](../src/workspace/capture.ts) | The source adapter parses the checkpoint. Session and workspace capture use the same selection. Publish the ref after capture and any [share review](../src/share-review.ts). |
| Export or transfer | [exportSaved](../src/operations/export.ts), [handoff](../src/operations/handoff.ts) | Export the ID just saved, even if the name later moves. An export failure leaves the save intact. For a live handoff, check the receiving project before choosing what to capture. |
| Prepare | [prepareLoad](../src/operations/load.ts), [load source](../src/load-source.ts) | Resolve the name or archive once. Keep the same root through collection selection and revalidation. |
| Restore | [restoreSource](../src/migration/restore/source.ts), [receivers](../src/harnesses/types.ts), [conversion](../src/migration/conversion/stream.ts) | Read Native and View independently. Use the target's replay or projection rules below. The image layer stages files and handles publication and rollback. |
| Confirm | [desktop restore](../src/desktop-restore.ts), [receipt](../src/migration/restore/receipt.ts) | Distinguish files written, plugin registration queued and activation accepted. Render the resume command at the calling boundary. |

Returning to Codex from a Pi image projects that image's View into Codex. Loading the original Codex image can replay its own Native. Neither operation automatically merges two sessions. Pi Roam always projects text, even on a same-host transfer. T3 Code delegates writing to a [provider](../src/harnesses/t3code/target.ts) and reports project delivery separately.

## Where a change belongs

- **History** can [collect](../src/history/collect.ts), [search](../src/history/search.ts) and [transfer](../src/history/transfer.ts) without the CLI. Its [client declarations](../src/history/clients.ts) determine which native readers run and in what order. The [file readers](../src/history/native-files.ts) share discovery rules with migration without loading its adapter registry.
- **Presentation** owns shared [receipt formatting](../src/presentation/format.ts). Keep launcher quoting in [platform](../src/platform/shell.ts). SSH commands use POSIX quoting even when the local prompt uses PowerShell.
- **SSH** shares [runtime selection and bootstrap](../src/transport/ssh/remote.ts) between [History](../src/history/ssh.ts) and [image transfer](../src/ssh.ts). Each caller owns its protocol. The [installer](../src/transport/ssh/bootstrap.ts) runs before Capsule is available on the remote machine.
- **Host behavior** lives in [adapters](../src/harnesses/registry.ts) and receivers. Keep installers in the [install registry](../src/harnesses/install-registry.ts). For a new host, follow [Adding a harness](ADDING-A-HARNESS.md). Check identity and projection with [native replay tests](../test/native-replay.test.ts) and the [route matrix](../test/chat-surface-matrix.test.ts).
- **Storage** owns [encoding](../src/object-format.ts), [graph validation](../src/graph-admission.ts) and [refs](../src/store.ts). Offline admission must work without loading live adapters. [Distribution](../src/distribution.ts) validates external objects before publication.
- **Graph proofs** live in [storage/graph](../src/storage/graph/seal.ts). Admission checks objects and passes a delta to the seal writer. The SQLite snapshot and its incremental tail implement the same [reader interface](../src/storage/graph/types.ts). Keep client format checks outside proof storage.
- **Pi Roam** shares the [inbox](../integrations/pi-roam/inbox.ts) and [history](../integrations/pi-roam/history.ts) protocol with the separately installed plugin. Keep the SDK on the plugin side. [Dependency tests](../test/harness-adapters.test.ts) exercise this boundary.

See [Contributing](../CONTRIBUTING.md) for build commands, branch targets and the checks to run before opening a PR.
