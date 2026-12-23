# The .capsule image format, version 1

A `.capsule` transports a graph of immutable objects. Its **image ID** is the SHA-256 of the root manifest's bytes. The same image can travel in a full archive, a delta archive, or through a registry. Each transport preserves the image ID. Hashing the entire archive gives a different identifier. A **ref** is a mutable store-local name that resolves to an image ID.

Start with the checked-in [systems paper reviewer capsule](samples/systems-paper-reviewer.capsule). It is an 11,130-byte full archive containing 23 objects and 8,659 payload bytes. Its root is `f17e6a8be154a8dec053d36dd3d9ea6dec45a1e79119dae2061eb5468f7dc29e`. The root describes a Codex skeleton workspace, one native segment and eight projected messages. From the repository root, inspect it with:

```sh
cap inspect docs/samples/systems-paper-reviewer.capsule
```

## 1. The outer file

All offsets and lengths are **bytes**. A control frame consists of a four-byte unsigned big-endian length followed by exactly that many bytes of UTF-8 JSON. The maximum control payload is 131,072 bytes. There are no separators between frames and binary payloads. Counts and object sizes must be nonnegative JavaScript safe integers.

| In order | Contents |
| --- | --- |
| Magic | Eight ASCII bytes `CAPSULE1` (hex `43 41 50 53 55 4c 45 31`). The legacy `.agb` signature is `41 47 42 31 0d 0a 1a 0a` and uses the same subsequent framing. |
| Header frame | `{"version":1,"image":"<root>","base":null,"objects":23}` for the example. A delta names the base image ID here. |
| Object frame | `{"op":"object","id":"<sha256>","size":<bytes>}`. IDs are 64 lowercase hexadecimal digits in strictly ascending order. |
| Object body | Exactly `size` bytes. Compute SHA-256 over these bytes alone. Repeat frame and body exactly `objects` times. |
| End | Exact EOF. Reject truncated payloads, duplicate or unordered IDs and trailing bytes. |

The angle-bracket values above denote fields to substitute. Object bodies can contain any byte, including newlines and the magic sequence. An independent reader can stream an object directly to temporary storage while checking its hash. A control-frame length does not limit the size of an object. [Bundle reader and writer](../src/bundle.ts) · [Framing and hash verification](../src/binary-frames.ts)

## 2. The root manifest

`kind:"image"` and `version:1` identify the logical image schema. This version, the bundle header version, and the native harness log version are separate fields with separate readers. The following table distinguishes graph edges (other object IDs) from inline values.

| Field | Encoding and purpose |
| --- | --- |
| `harness`, `harnessVersion`, `cwd` | Source adapter ID, producer or reader-profile version, and original workspace path. Some logs record a schema version without an application release. |
| `workspace` | Required root tree ID, even when the workspace mode selects an empty tree. `workspaceMode` may be omitted for the default full snapshot, or select `skeleton` or `none`. |
| `native[]` | Required nonempty ordered list of payload IDs. Concatenation yields the admitted, sanitized source-native JSONL stream. |
| `view.header`, `view.messages[]`, `view.model` | IDs of a header object, ordered message objects and a model object. This is the effective conversation at the captured checkpoint. |
| `view.hiddenUserRows[]`, `view.summaryRows[]` | Optional zero-based message positions for hidden inputs and summaries. Each array is strictly increasing and in range. A position cannot belong to both. |
| `resources`, `resourceRoot`, `git`, `artifacts`, `policy` | Optional edges to resource, Git and artifact trees, or a policy manifest. `resourceRoot` is the original path used to rebind resources. The working tree and Git administrative state have separate roots. |
| `parent`, `branch`, `leafId` | Optional lineage. `parent` references another *image*. Branch identity and a host's selected history leaf are inline values. |
| `platform`, `nativeExtensions`, `externalServices` | Optional source OS/architecture, observed compatible native features and declared service dependencies. Reauthorization and live service state belong to the receiver. |
| `workflow` | Optional sharing provenance with source, original turn count, selected turns and folded tool-result count. This information describes selection; it does not pull discarded private history into the closure. |
| `redactions`, `notes` | Redaction count, excluded paths, optional skipped external symlinks, and capture notes. Restore-time changes are written separately in `recovery.json`. |

The store uses SHA-256 of the exact stored bytes. Its writer canonicalizes structural JSON by sorting object keys while retaining array order. The capture path serializes **view** objects with ordinary `JSON.stringify` to preserve observable property order in prompts and tool schemas. A reader verifies the stored bytes before parsing. Reformatting JSON and hashing the result can change an object ID. [Manifest types](../src/types.ts) · [Capture and restore](../src/image.ts) · [Store encoding](../src/store.ts)

## 3. Workspace and conversation objects

A directory object contains `kind:"tree"`, optional `mode`, and `entries`. A regular entry has `name`, `kind:"file"` or `"tree"`, and an object ID. A link entry carries `kind:"link"` and its relative `target` inline. A file object contains `kind:"file"`, permission `mode` and an ordered `chunks` array. Concatenating the chunk payloads reproduces the captured file bytes. Current Gear CDC split points use a 256 KiB minimum, 1 MiB target and 4 MiB maximum. The final chunk may be smaller. Fixed-size chunks from older v1 writers also restore because the file node records the order. A receiver validates names, modes, graph structure and link containment before materialization. [Streaming engine](STREAMING-ENGINE.md) · [Path policy](WORKSPACE-POLICY.md)

The native plane and the view answer different questions. A Pi tree can contain abandoned leaves, a DSH surface can replace earlier messages, and a Claude request can reference an earlier message by digest. Same-host restore can use the source records. Cross-host projection starts from the effective view and translates typed tool calls and results into the receiver's dialect. The receiving host owns its executable tools, provider configuration and credentials. Source events outside the visible chat can still matter for native resume.

The current writer ends a native segment at a record boundary, flushing after 64 rows or near 1 MiB. A large single record can occupy its own larger segment. A v1 reader must also accept earlier segments that split a row and decode their concatenation. Sanitization, branch selection, path relocation and provider-bound signatures affect fidelity. A native JSONL plane preserves admitted record semantics; it does not preserve original whitespace, source Zstandard framing or a complete private host database. Antigravity contributes its supported full transcript mirror and validated artifacts. Incoming Antigravity workspace attachment has a separate contract from native session restore. [Five native formats and evidence boundaries](session-formats/README.md)

## 4. Closure, deltas and publication

A full bundle contains each distinct object reachable from the root, including reachable parent images, exactly once. Ordered references such as a file's chunk list can repeat the same ID. For a delta, the writer sends `closure(image) − closure(base)`. The importer must already possess a verified base closure. The archive's transfer base and the manifest's lineage parent serve different purposes.

The importer checks the signature, frame counts, payload SHA-256 values and inventory. It stages immutable data, checks the reconstructed graph (including native admission for the declared harness), then optionally publishes a ref with a compare-and-swap check. A correctly hashed but malformed tree, a missing reachable object, or an unexpected extra object invalidates the transfer. Staged data may remain available for retry. An unsuccessful import cannot advance the named ref to an incomplete graph. Bundle creation stages a sibling temporary file and refuses to overwrite an existing output. [Graph validation](../src/distribution.ts) · [Registry and SSH transport](REGISTRY-PROTOCOL-V1.md)

Object hashes let a recipient verify byte integrity. They establish neither publisher identity nor permission to share a conversation. A full image may include private source, history and reachable ancestors. For sharing, derive an image with `cap save --from ... --share` selecting the intended turns and content, and run `cap audit` on the resulting reachable graph. [Workflow sharing](WORKFLOW-SHARING.md)

## 5. Conformance checks

The [format smoke suite](../test/session-format-smoke.test.ts) reads the JSON examples in the five host specifications and completes them with synthetic conversation fixtures. A small independent wire reader checks framing, digest coverage and ordering against the produced file. Each case unbundles into an empty store, restores the binary workspace marker and checks authored conversation, native tool name, call/result pairing and final assistant text on the destination. Negative cases cover unsupported Pi versions, open DSH turns, orphan Codex tool results, inconsistent Claude request digests and duplicate Antigravity step indices. The existing [cross-harness matrix](../test/chat-surface-matrix.test.ts) covers all source/target pairs, including explicit native receiver rejection for Antigravity.

These checks run in the GitHub [CI workflow](../.github/workflows/ci.yml) on pushes and pull requests. From the repository root with development dependencies installed, run the same focused checks with:

```sh
bun scripts/sandbox-test.ts -- "$(command -v bun)" test "$PWD/test/session-format-smoke.test.ts"
```
