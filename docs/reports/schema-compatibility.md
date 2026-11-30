# Native log compatibility

Agent Capsule captures a closed checkpoint. Pi v3, DeepSeek Harness v4 and Codex rollouts each assign different meanings to history updates. The reader keeps recognized extensions in native storage and records the compatibility decision in the receiver's `recovery.json`.

| Host | Accepted extension tested | Changes that stop publication |
|---|---|---|
| Pi 1.5.2 | Nested assistant statistics and extra accounting data in a usage entry | An unknown history replacement or a tool call missing its pairing ID |
| DeepSeek Harness 0.2.2-rc.3 | Additional settlement statistics and an explicitly ignorable event outside the active surface | An unknown required event or an unknown ignorable event attempting to change the surface |
| Codex CLI 0.135.0 | A structurally valid producer version, tool annotations, numerical telemetry or a new metadata-only event | An unknown declared rollout format or an opaque compaction without a replacement history |
| Claude Code 2.1.332 | Mixed-version rows, independent MCP heartbeats and linked status-bar records | Broken ancestry, missing request archives, unpaired tool output or unknown compaction |
| Antigravity full transcript mirror | A completed SYSTEM quota counter | Opaque checkpoints, partial steps or unpaired tool output |

Producer versions and log formats are checked separately. A semantic version, including earlier releases, new major numbers and prerelease labels, selects the structural reader. The native validator still checks the persistent format, prompt-bearing data and closed checkpoint. For Claude, an older transcript needs the request archive used to reconstruct its prompt. A version number alone cannot supply a missing archive.

For versioned readers, `recovery.json.compatibility.tier` is `verified-exact` on the pinned baseline or `compatible-structural` when a different producer, reader or peripheral record shape was admitted. For mixed Claude histories the receipt identifies a nonbaseline producer even if the final row came from the pinned release. Doctor reports the installed binary's version tier. It checks individual logs during capture. New peripheral metadata stays in native records. A foreign restore also writes `source-native.jsonl` and records a count and up to eight example record types in the recovery notes. Fields that encode nested messages, tool results or history operations require explicit interpretation.

The original twelve fixtures run through normal capture, publication and homogeneous recovery. The positive cases compare the restored JSONL bytes after relocating the workspace root, save again, and repeat with capture caches disabled. The negative cases attempt publication over an existing named ref, reopen that ref, and check the previous conversation and file.

Codex records its producer version. Pi and DSH logs normally record their format version. Their warning identifies the projection reader when available. An unknown change to conversation structure raises an error. The exact baseline fixtures recover without a compatibility warning. An independent test generated a log with the official Codex 0.135.0 binary, added synthetic forward-version metadata, and resumed using the same binary against a local provider. The first receiving request included the original instruction, and a native shell call wrote its value. The synthetic version declaration was 0.136.2.

## ARM package verification

Two fresh npm installations on x64 selected ARM64 packages for Darwin and Linux with lifecycle scripts disabled. The selected libsql binaries matched the locked prebuilt archives. The Darwin workspace helper contains both x64 and ARM64 machine code. The Linux AArch64 installation ran under QEMU 10.0.13 on a physical x64 host in an srt sandbox. Node 22.3 used the libsql prebuild. Node 24.22.3 and Bun 1.4.4 exposed the node:sqlite interface. All three saved a Codex session, restored its workspace and view for Codex, Pi and DSH, verified the Store, and repaired a deliberately removed loose object from its checked SQLite copy. These are CLI and storage results. Physical ARM host continuation has a separate matrix cell.

In this earlier release, the Node 22.3 package installation emitted an engine warning from sandbox-runtime 0.0.83, which declares Node 22.12 or newer. The experiments used a separate supported sandbox coordinator. During development Node 22 exposed a difference in the type returned for a SQLite BLOB. The corrected reader accepts both a typed byte view and an ArrayBuffer, hashes each part, and verifies the complete object before replacing a loose copy. An older QEMU 6.2 run of Bun exited with a segmentation fault. The complete Bun result above uses QEMU 10.0.13.

[Capability matrix](../MIGRATION-MATRIX.md) · [Checks, source hashes, archive and runtime identities](../../benchmark/capabilities/schema-platform.json)
