# Agent-Native Distribution Protocol v1

Every Capsule snapshot is an immutable **image root**, and a **ref** is a mutable pointer to one root. Because the object graph is content-addressed, an HTTP team registry, a direct SSH pipe, and a single-file `.capsule` archive all move the exact same bytes—and a recipient can open the result immediately in Pi, DeepSeek Harness, Codex, or the CLI.

## Object Graph & Atomic Publication

Every object ID is the lowercase 64-character hex SHA-256 of its stored bytes. Because JSON key order in a captured model view affects prompt equivalence, view payloads are copied verbatim rather than re-serialized. A v1 image closure spans its workspace tree, resource tree, Git snapshot, policy manifest, native log segments, model descriptor, view header, per-message records, and any parent images; tree entries point to subtrees or file nodes, file nodes point to ordered opaque byte chunks, and traversal follows each object’s declared type.

Distribution ref names match `[A-Za-z0-9][A-Za-z0-9._-]{0,127}` (raw 64-hex digests and suffixes `.lock` / `.tmp`, case-insensitive, are reserved). Refs are scoped per store—use separate stores and tokens when teams need separate access boundaries.

Publishing a ref follows five atomic stages:

1. **Snapshot the current head.** The receiver reads the destination ref (including `null` when absent); callers can pass an explicit `expected` digest to enforce compare-and-swap.
2. **Negotiate & stage missing objects.** Only missing digests are streamed into private tempfiles, verified against both byte length and SHA-256, and moved into a per-root incoming cache (`STORE/incoming`).
3. **Validate the full closure from the root.** Before anything becomes visible, the receiver validates the union of newly staged and already-committed objects starting from the root itself—checking file modes, typed JSON and native JSONL framing, tree entry names/duplicates, symlink containment within each tree, and policy manifests. A sender’s inventory list alone is never trusted as proof of completeness.
4. **Compare-and-swap the ref.** Under the store’s writer transaction, the receiver re-checks the destination ref against `expected`, hard-links the validated closure into the immutable object store, and atomically renames the ref file into place. Any missing chunk, invalid graph, or concurrent head update leaves the previous ref untouched.
5. **Materialize the workspace separately.** Restoring files stages a fresh directory, applies verified symlinks and POSIX permissions, and renames the directory into place as a separate step after ref publication. If the target directory already exists, the validated image can still be restored into another path; if a connection drops right after the rename, `recovery.json` inside the restored directory identifies the root so retries leave that checkout intact.

### Resource Bounds & Crash Recovery

- Binary hashing runs in bounded buffers. Metadata objects (image, tree, file-node, policy) cap at `64 MiB`; projection objects and native JSONL segments stream-validate syntax with a JSON nesting limit of `512` (preserving backward compatibility with legacy records above `64 MiB`). Filesystem trees cap at `1,000,000` entries and `256` directory levels.
- Completed incoming objects survive disconnects and server restarts; interrupted uploads restart cleanly from byte `0` and are never exposed via read endpoints until a ref update succeeds. Operators can prune stale `STORE/incoming` directories whenever writers are offline.

## HTTP Registry API (`/v1`)

Append `/v1` to a registry base URL (one store per base URL). Run behind TLS when exposed over a network, or tunnel to the loopback listener (`cap serve` binds plain HTTP on `127.0.0.1:8787` by default and prints the bound URL on startup, including ephemeral ports chosen with `--port 0`).

| Endpoint (under `/v1`) | Request Body | Success Response |
| --- | --- | --- |
| `GET /refs/{name}` | None | `{"image": SHA_OR_NULL}` |
| `POST /missing` | `{"image": SHA, "objects": [SHA, …]}` (`≤ 512` unique IDs/batch) | `{"missing": [SHA, …]}` (subset of offered IDs) |
| `PUT /incoming/{image}/{object}` | Raw object bytes with `Content-Length` | `{"stored": SHA}` (or `204` with `?ack=empty`) |
| `PUT /refs/{name}` | `{"image": SHA, "expected": SHA_OR_NULL}` (`expected` required) | `{"image": SHA, "reachableObjects": N}` |
| `GET /graphs/{image}[?have={base}]` | Optional locally validated `base` root | Newline-delimited 64-hex digests in traversal order |
| `GET /graphs/{image}/objects/{id}` | None | Raw object bytes (client verifies size and SHA-256) |

### Wire Optimizations & Concurrency Rules

- **Delta offers & bitmap responses.** When a server holds a sealed, validated closure for a ref, `GET /refs/{name}` includes `"verified": true` so a sender with that same verified base locally can offer only `closure(new) − closure(base)` (falling back to a full offer against older servers). Passing `"format": "bitmap"` on `POST /missing` requests a compact `{"bitmap": "BASE64"}` reply (1 bit per offered ID, LSB-first within each byte, zero-padded); clients accept either JSON lists or bitmaps, and `?ack=empty` on `PUT /incoming/...` lets servers reply with an empty HTTP `204`.
- **Control & object limits.** JSON control bodies are UTF-8 and capped at `128 KiB`; opaque object uploads require `Content-Length` and default to a `512 MiB` ceiling per object in the reference server. Downloads accept `Content-Length` or `X-Capsule-Object-Size` on chunked responses (verifying agreement when both headers are present).
- **Pinned graph reads.** Downloads only serve objects belonging to a published closure. Readers keep a `10`-minute inventory cache (up to `8` recent graphs) so an in-flight pull can finish against an immutable root even if the named ref advances; supplying `?have={base}` (only after validating `base` locally) subtracts `closure(base)` from the inventory stream (returning `0` bytes when identical).
- **Compare-and-swap conflicts.** Concurrent writers racing on the same `expected` head result in one winner and HTTP `409` for the rest (`--expected absent` enforces create-only; `--expected <sha>` pins an update; `sync --watch` advances its expected head on each cycle and halts on external edits). If a network drop loses the final `PUT /refs/{name}` response, re-reading the ref tells the client whether its pinned update landed.

### Authentication & Byte Accounting

Clients send `Authorization: Bearer <token>` from `CAPSULE_REGISTRY_TOKEN`; the server reads `CAPSULE_REGISTRY_READ_TOKEN` (`GET` only) and `CAPSULE_REGISTRY_WRITE_TOKEN` (read + write) at startup. Loopback listeners allow anonymous reads with writes disabled when no tokens are set, whereas non-loopback bindings require at least one token. Credentials embedded in URLs are rejected, and `Authorization` headers are never forwarded across HTTP redirects.

Standard status codes apply: `400` (malformed data), `401` (missing/bad token), `403` (insufficient scope), `404` (unknown graph), `409` (CAS head conflict), `411` (missing `Content-Length`), and `413` (payload too large). On shutdown, the reference server logs entity-body byte counters separately for uploaded objects, control JSON, graph inventories, and object downloads (excluding HTTP headers, TLS framing, and TCP retransmissions).

## Serverless SSH Transport

The client runs `ssh` without a PTY and starts `capsule transport-stdio` under the remote user. Standard `~/.ssh/config`, keys, and host-key checks apply. Set `CAPSULE_SSH_REMOTE_BIN` to an absolute remote executable path to bypass discovery and installation.

Selecting a host for `cap recall`, `cap push` or `cap pull` starts automatic setup on that connection, including in scripts and JSON mode. The host picker explains the changes before selection. Listing hosts, canceling the picker and local collection make no SSH connections. The old `--install-remote` flag is optional and has no effect on SSH pushes or pulls.

A missing or older Capsule is installed at the initiating CLI's exact version, including any prerelease tag. Equal and newer versions are reused without setup. The installer can upgrade a verified user-owned npm installation in place. Otherwise it uses `~/.local/share/agent-capsule/ssh` and leaves system installations alone. The remote package manager needs access to that release in the npm registry. Lifecycle scripts are disabled.

The host prefers Node.js 22+ with npm, then Bun 1.4+. If necessary, it downloads Node.js 24 LTS with npm from nodejs.org into the private `runtime` directory. If Node is unavailable or incompatible, it can download a private Bun from the official GitHub release into `bun`. Supported targets include Linux and macOS on x64 and arm64. Downloads require HTTPS via `curl` or `wget`, `sha256sum` or `shasum`, and either `tar` with gzip for Node or `unzip` for Bun. A SHA-256 mismatch stops the download process before extraction. Staging files are removed after each attempt.

A private installation appends the dedicated `commands` directory to the login `PATH` in the first applicable Bash login file (`.bash_profile`, `.bash_login`, `.profile`), Zsh’s `.zprofile` or the POSIX `.profile`. It preserves earlier commands on `PATH` and refuses to replace unrelated launchers or follow profile symlinks. Log in again for `cap` and `capsule`, or use `~/.local/share/agent-capsule/ssh/commands/cap` directly. Private runtimes stay out of the login `PATH`. Running `cap update` from this installation updates the same prefix.

After installation or upgrade, `cap setup --json` configures skills and plugins for detected clients. Setup cannot consume protocol input or write to protocol stdout. If setup fails, the transfer stops. Correct the error and run `cap setup` on the host. For recall, the initiating CLI still sends its own reader. A working runtime can return readable history with a `remote-setup-failed` issue. If no compatible reader runtime is available, the receipt reports `runtime-missing`.

A push verifies the local image before connecting. The destination store can be empty. A pull requires the image to exist in the selected remote store.

Frames use a 4-byte unsigned big-endian length prefix followed by `≤ 131,072` bytes of UTF-8 JSON on `stdout` (raw object bytes immediately follow an `object` header frame; `stderr` is reserved for human diagnostics):

| Step | Sender | Frame Summary |
| --- | --- | --- |
| 1 | Initiator | `hello` — protocol ID ([handshake constants](../src/ssh.ts)), `direction: "push" \| "pull"`, absolute remote `store`, and push options or pull selector |
| 2 | Image sender | `image` — root digest `image`, unique object `count`, and optional `"delta": 1` |
| 3 | Sender → Receiver | `offer` (`≤ 1,024` IDs) → `need` (subset of missing IDs) |
| 4 | Image sender | `object` (`id`, `size`) immediately followed by `size` raw bytes for each requested digest |
| 5 | Receiver | `received` batch acknowledgment (steps 3–5 repeat until all offered IDs are accounted for) |
| 6 | Sender → Receiver | `commit` → receiver validates full closure, updates ref (and optional `--into` workspace), replies `published` with byte/object counts and restore receipt |

When both peers advertise `"delta": 1`, the sender offers the root digest alone first so the receiver can reply with a locally verified `base` digest; the sender responds with `plan` (`base` or `null`) and offers only `closure(image) − closure(base)`—meaning an unchanged repeat push transfers zero object bytes. Partial objects truncated by EOF are discarded while completed objects stay cached for retries, and reverse pulls run over the same outbound SSH connection so workstations never need `sshd` enabled.

## Portable Capsule Archive (`.capsule` / `.agb`)

The [Capsule image format](CAPSULE-IMAGE-V1.md) defines the manifest, object graph and archive layout and walks through a downloadable sample.

A `.capsule` file packs the exact same verified object graph into one offline binary archive (`CAPSULE1` magic, while transparently reading legacy `.agb` `AGB1` files):

| Section | Wire Layout |
| --- | --- |
| Magic (`.capsule`) | 8 bytes: `43 41 50 53 55 4c 45 31` (`CAPSULE1`) |
| Magic (legacy `.agb`) | 8 bytes: `41 47 42 31 0d 0a 1a 0a` (`AGB1\r\n\x1a\n`) |
| Header | 4-byte BE length + JSON `{"version": 1, "image": SHA, "base": null_OR_SHA, "objects": N}` |
| Object records | `N` records sorted in ascending SHA order: `{"op": "object", "id": SHA, "size": BYTES}` + raw bytes |
| Trailer | Exact EOF right after the `N`th object (missing, extra, or trailing bytes are rejected) |

Full archives carry `closure(image)`; delta archives (`--base`) carry `closure(image) − closure(base)` and require the complete verified `base` closure on import. Archive writers stage into a sibling tempfile and refuse to clobber existing output paths.

## Cross-OS & Host Boundaries on Restore

Images record source OS and CPU architecture, and `recovery.json` logs both the receiving platform and workspace path relocation. Whenever OS, architecture, or workspace path changes, Capsule injects an explicit host-change note into the next native prompt context without copying environment variables or re-executing historical shell/tool calls.

Regular files and directories preserve their 9 POSIX permission bits (`rwx` for user/group/other, applied to directories after children are written), relative symlinks resolve within their captured tree, and file line endings remain untouched; numeric UIDs/GIDs and extended OS ACLs are intentionally excluded.

## Sealed Closure Index, GC & Public Share Gate

Each store maintains a private SQLite index recording typed graph membership, verified parent links, subtree depth/link invariants, and a hash-verified compact replica of admitted objects sealed against the database file’s inode, byte size, and nanosecond timestamps. That seal lets subsequent transfers skip re-walking every loose file while automatically falling back to full loose-object re-verification if the database seal changes (and reconstructing any missing loose file from the verified replica before end-to-end hashing on the wire).

```sh
cap store gc --store DIR --dry-run --prune-incoming
```

Drop `--dry-run` to prune unreachable objects and stale incoming directories under an OS store lock. Named refs retain their full ancestor and object closures, active uploads hold a renewable `1`-hour lease on staged objects, and download inventories pin roots for `10` minutes between requests.

Before pushing or exporting a public image, derive a shareable image with `cap save --share` and run `cap audit <name|file>` to inspect its reachable contents. Lastly, writers can append `?confirm=<root>` to `GET /refs/{name}` to verify in a single round trip (`verified: true`, `confirmedCount`) that a remote ref already points to a sealed copy of `<root>`.
