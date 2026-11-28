# Agent-Native Distribution Protocol v1

A checkpoint is an immutable **image root**. A **ref** is a mutable name pointing to one root. A team registry, an SSH peer and an offline importer can distribute the same image byte for byte. A recipient can resume it using the existing Pi extension or DSH plugin.

## Object graph and publication

An object ID is the lowercase, 64-digit SHA-256 of the exact stored bytes. JSON property order in a captured model view is significant. Copy those bytes verbatim. The closure of a v1 image comprises its workspace, resources, Git tree, policy manifest, native log segments, model, view header, per-message records and all parent images. Tree entries point to subtrees or files, and file nodes point to ordered chunks. Traverse references according to the object's role. File chunks are opaque bytes.

A distribution ref matches `[A-Za-z0-9][A-Za-z0-9._-]{0,127}`. A digest, or a name ending in `.lock` or `.tmp` (case-insensitive), is reserved. Names identify refs in one store. Share separate stores and tokens with teams that need separate access scopes.

1. The receiver records the destination ref value, including absence. An explicit `expected` pins the caller's chosen head.
2. Negotiate available object IDs. The receiver streams each missing object into private temporary storage, checks its length and SHA-256, then installs the complete object in an incoming cache scoped to the proposed root.
3. Before publishing, validate the **union** of admitted and previously committed objects against the root. This includes file modes, typed JSON and native session framing, tree names and duplicates, symlink chains within each tree, and policy contracts. The receiver derives the closure from the actual root. The sender's inventory alone cannot establish completeness.
4. Under the same writer transaction used for local ref updates, compare the destination ref again, link the validated closure into the immutable store, and atomically rename the prepared ref. Missing data, invalid graphs and lost comparisons leave the previous ref intact.
5. Restore into a fresh directory. Files are staged first, checked links and permissions are applied, and the directory is renamed into place. Ref publication and workspace creation have separate completion boundaries. If the directory already exists, the validated image can be loaded into a different destination. If the connection drops after the rename, the destination’s recovery.json identifies the restored root. A retry preserves that existing directory.

The reference implementation hashes binary data in bounded buffers. Image, tree, file-node and policy metadata objects have a 64 MiB bound. Projection objects and native JSONL records are syntax-checked as a stream, including legacy records over 64 MiB. Their nesting limit is 512. A filesystem plane may expand to at most one million entries and 256 subdirectory levels. The local v1 load API also supports legacy data. Completed incoming objects survive a disconnect or server restart. A partial object restarts at byte zero. Cancellation of a ref update never makes an incoming object addressable over the read API. The reference server keeps its per-root incoming cache under `STORE/incoming`. Published objects share data with cache entries through hard links. An operator can reclaim old incoming directories when all store writers are offline.

## HTTP API

A registry base URL designates one store. Append `/v1` and the paths below. Use HTTPS at the external endpoint or access the loopback service through an SSH tunnel. The bundled listener speaks HTTP and defaults to `127.0.0.1:8787`. The CLI prints its bound URL on startup, including the selected port when `--port 0` is used.

| Method and path under `/v1` | Request | Successful response |
| --- | --- | --- |
| `GET /refs/{name}` | None | JSON `{"image":SHA_OR_NULL}` |
| `POST /missing` | JSON `{"image":SHA,"objects":[SHA,…]}`, ≤512 distinct IDs per batch | JSON `{"missing":[SHA,…]}`, a subset of the offer |
| `PUT /incoming/{image}/{object}` | Exact object octets with `Content-Length` | JSON `{"stored":SHA}` |
| `PUT /refs/{name}` | JSON `{"image":SHA,"expected":SHA_OR_NULL}`. Supply the field on every call. | JSON `{"image":SHA,"reachableObjects":N}` |
| `GET /graphs/{image}[?have={base}]` | Optional previously validated base image | Stream of 64 ASCII hex digits and LF per object, in arbitrary traversal order |
| `GET /graphs/{image}/objects/{id}` | None | Object octets. The client verifies the advertised size and the digest. |

A reference server can include `"verified":true` in a ref lookup when it holds a sealed, fully validated copy of the image closure. A sender with a verified local copy of that base offers the set difference. Older servers receive a full offer. An optional `"format":"bitmap"` on a missing request asks for `{"bitmap":"BASE64"}`. Decode exactly one bit per offered ID, least significant bit first within each byte. A set bit requests the object. Padding bits must be zero. Both response forms are accepted. A client can append `?ack=empty` to an object upload to request HTTP 204 after successful admission. Servers that return the JSON acknowledgement remain interoperable. Ref publication still compares the expected digest.

Control bodies are UTF-8 JSON objects limited to 128 KiB. A published root includes its image ancestors. Downloads address only members of a published closure. A reader with a pinned inventory can continue against that immutable root after the ref advances. If a superseded root loses its pin and is no longer reachable, restart lookup from the named ref. The reference service caches up to eight recently used graph inventories for ten minutes of inactivity. A receiver supplies `have` only after validating that base locally. A known base subtracts its closure from the inventory, and an unknown base yields the full inventory. An empty difference has a zero-byte inventory body.

Object uploads require `Content-Length`. On downloads the receiver accepts `Content-Length`, `X-Capsule-Object-Size` or legacy `X-Agent-Go-Object-Size` for a chunked body and checks agreement when multiple headers exist. The reference HTTP implementation defaults to a 512 MiB ceiling per opaque object. Controls and object bytes have separate size limits.

An unchanged push still compares and publishes the expected head. A changed push may subtract the locally known closure of the confirmed remote head before missing-object negotiation. Concurrent writers that read the same expected head can advance the ref only once. HTTP 409 asks the losing caller to re-read the ref and decide which image to publish. The CLI accepts `--expected absent` for create-only publication and `--expected <sha>` for a pinned update. If the final acknowledgment was lost, read the ref to check whether the pinned update already succeeded. An SSH watch advances its expected head after each successful update and stops on a competing change.

### Authentication and accounting

Clients use `Authorization: Bearer <token>`, supplied to the CLI in `CAPSULE_REGISTRY_TOKEN` (or legacy `AGENT_GO_REGISTRY_TOKEN`). The server reads `CAPSULE_REGISTRY_READ_TOKEN` and `CAPSULE_REGISTRY_WRITE_TOKEN` (falling back to `AGENT_GO_REGISTRY_*`) at startup. A write token may also read. A read token grants GET operations. Configure different values for the two roles. Without tokens, the service accepts anonymous reads on loopback and disables writes. Binding a non-loopback listener requires at least one token. The client rejects credentials embedded in URLs and does not follow redirects carrying authorization.

Typical errors are 400 for invalid data, 401 for missing/incorrect authentication, 403 for insufficient permission, 404 for an unknown graph, 409 for an expected-head conflict, 411 for a missing object length, and 413 for an oversized body. A client must check HTTP status before accepting a payload and must verify the root before local publication.

The reference service reports counters on shutdown. Upload payload bytes are counted while the request body is consumed. Control request/response bytes, inventory bytes and object downloads are tracked separately. These are HTTP entity-body measurements. TLS records, HTTP headers and TCP retransmissions belong to a different measurement layer.

## SSH pipe

Both peers need Capsule (`agent-capsule`) or legacy `agent-go` and its CLI runtime, plus working SSH access. There is no registry service to start. The initiator runs OpenSSH without a PTY and starts `capsule transport-stdio` with automatic fallback to `agent-go transport-stdio`. For a non-interactive login that requires an absolute path, set `CAPSULE_SSH_REMOTE_BIN` (or `AGENT_GO_SSH_REMOTE_BIN`) to the executable. Host, optional login and port are separate SSH arguments. Store and destination paths travel inside frames. Standard SSH config, authentication and host-key checking apply.

Each control frame is a four-byte unsigned big-endian length followed by ≤131072 bytes of UTF-8 JSON. Binary bodies follow their control frame immediately. Stdout is reserved for frames and stderr carries diagnostics.

| Order | Sender | Frame |
| --- | --- | --- |
| 1 | Initiator | `hello` with `protocol:"agent-go/ssh/1"`, `direction:"push"\|"pull"`, absolute remote `store`, and push `options` or pull `selector` |
| 2 | Image sender | `image` with root `image` and distinct object `count` |
| 3 | Image sender → receiver | `offer` with up to 1024 `ids`; peer responds with `need` and its missing `ids` |
| 4 | Image sender | One `object` frame with `id` and integer `size`, followed by that many raw bytes, per requested ID |
| 5 | Receiver | `received` for the batch. Repeat from step 3 until the offered count is reached. |
| 6 | Image sender → receiver | `commit`; verify exact inventory and closure, publish and optionally load. Reply `published` with image, reachable count, transferred bytes/count and optional restore receipt. |

A sender with delta support adds `"delta":1` to `image` and sends the root as its first one-ID offer. A receiver can use the first `need` reply to announce `"delta":1` and a `base` hash whose complete graph it has verified. After the first `received`, the sender replies with `plan` and the agreed base, or `null` for a full transfer. The remaining offers cover the exact difference between the two closures, excluding the root already offered. A repeated push therefore offers just the root and transfers no objects. The receiver checks the declared full count and exact inventory before publishing. A peer that omits the capability uses ordinary v1 offers. The initiator reports `wire.sentBytes`, `wire.receivedBytes` and `wire.controlBytes` for the framed byte stream. These counters exclude SSH encryption, authentication and packet headers.

Errors may end the exchange with an `error` frame. EOF before an object boundary discards that partial object. A repeat exchange reuses completed objects. A remote `--into` is an absolute path **on the receiver**. For reverse migration the initiator can pull over the same SSH connection, without running an SSH server on its workstation. The target harness can open a transferred ref with its native `/go load`.

## Portable Capsule Archive (`.capsule` / `.agb`)

A `.capsule` is a single self-contained binary file. It transmits the exact same verified object graph without a server or shared filesystem. The reader accepts both `CAPSULE1` (`.capsule`) and legacy `AGB1` (`.agb`) signatures.

| Component | Encoding |
| --- | --- |
| Magic (`.capsule`) | Eight bytes, hex `43 41 50 53 55 4c 45 31` (`CAPSULE1`) |
| Magic (legacy `.agb`) | Eight bytes, hex `41 47 42 31 0d 0a 1a 0a` (`AGB1\r\n\x1a\n`) |
| Header | Length-prefixed JSON frame `{"version":1,"image":SHA,"base":null_OR_SHA,"objects":N}` |
| Records | Ascending distinct SHA order. Each frame `{"op":"object","id":SHA,"size":N}` is followed by exactly N raw bytes. |
| End | EOF immediately after the announced records |

The framing and integer rules match the SSH transport. A full bundle contains exactly the root closure. A delta contains exactly `closure(image) − closure(base)`. The receiver must already have a complete verified base, even when it has some of the delta objects cached. The importer verifies every record, rejects missing or extra records and trailing bytes, and then optionally publishes a named ref. Creating an archive uses a sibling temporary file and refuses to overwrite an existing output file. Neither form requires subsequent contact with the source machine.

## Host boundary on restore

New images record source OS and architecture. Recovery records the target pair and the workspace mapping. When either part changes, the restore engine adds a labelled host-change notice visible in the next native request. Older images with no platform metadata report an unknown source. Pi and DSH resolve executables, permissions and environment from the receiving host. Migration does not copy process environment variables or run historical shell/tool calls.

Files retain their POSIX permission bits (owner/group/other rwx), including executability. New directory nodes carry the same nine bits, applied after their children have been restored. Old trees use receiver directory defaults. Relative links are resolved within their captured tree, and ordinary workspace content retains its line endings. Source user IDs, group IDs and extended ACLs are outside these v1 fields.

## Verified closures in the reference store

The store records typed graph membership, a verified parent and newly introduced IDs in a private SQLite database. The same digest used as a file chunk and as structured JSON is checked in each role. Subtree reuse carries its depth, entry count and relative link targets so that moving a subtree triggers the correct checks at its new location. Session segments that split a native record go through the continuous stream validator.

The database also keeps one hash-verified copy of each admitted object in bounded fragments. This costs additional local disk space roughly proportional to unique admitted bytes. The copy allows later processes to reuse a verified root without inspecting every loose object. A local seal binds the database to its filesystem identity, size and nanosecond change and modification timestamps. Changing or losing that seal causes readmission from the loose store. During transfer, a missing or modified loose replica is reconstructed from the authority and checked against its original digest. An end-to-end recipient also hashes the transferred bytes. The storage owner controls both files, as with the refs themselves.

`store fsck` checks hashes in the loose store and the sealed authority and reports its size in bytes. Collection checks retained refs under an exclusive lock before discarding the rebuildable authority with its stale membership records. Active uploads defer removal. The next transfer or capture can rebuild the index.

## Retention and public transfers

Run `agent-go store gc --store DIR --dry-run --prune-incoming` on the machine holding the registry Store. Omit `--dry-run` to apply the reported collection. Named refs retain their entire parent and object graphs. An OS-backed store lock excludes collection during writes. The registry renews an upload lease during negotiation and transfer. For one hour after an interrupted upload, collection preserves staged and reusable immutable objects. Download inventories pin their root for ten minutes between requests. Clients can retry negotiation after a lease expires. Unnamed digests and old incoming directories can be collected. Use a named ref for checkpoints that must survive collection.

`push --public` and `bundle create --public` audit the exact selected digest before the first network request or output file. An incremental bundle exports the objects required beyond its declared base. The same public gate inspects the full reachable image. A recipient can audit a complete bundle directly, or supply a trusted local base Store for an incremental bundle.

### Confirming an unchanged push

A writer may append `?confirm=<root>` to a ref GET. When the current ref equals that root and the registry has verified its closure, the response includes `verified: true` and `confirmedCount`, the reachable object count. The registry checks write permission and leaves the ref unchanged. The client checks its expected ref and verified object count before accepting the receipt. Clients continue normal negotiation and compare-and-swap publication when the optional field is absent.

The SSH v1 hello keeps the legacy protocol spelling for older receivers. Current senders advertise `capsule/ssh/1` on the image frame. Current receivers confirm it on the publication receipt. A peer that omits the field uses `agent-go/ssh/1`. Both spellings identify the same framing. Set `CAPSULE_SSH_REMOTE_BIN` to select the remote executable. `AGENT_GO_SSH_REMOTE_BIN` remains a fallback.
