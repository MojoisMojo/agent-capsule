# Static Capsule Hub

A Capsule Hub serves audited `.capsule` archives over ordinary read-only static HTTP (such as GitHub Pages, S3, or CDN). Each official starter contains four authored teaching turns, a project skill and a worksheet. The source dialogues and deterministic build are in [workflows.ts](../examples/starter-agents/workflows.ts) and [build-starter-hub.ts](../scripts/build-starter-hub.ts).

## Publish a directory

Select refs explicitly, or use a dedicated store containing only the refs to publish. Every selected capsule must pass `audit-share` with zero findings before the builder writes any ref. Add project-specific phrases with `--deny-terms FILE`.

```sh
cap hub build systems-paper-reviewer --store ./teaching-store --out ./site/hub
python3 -m http.server 8000 --bind 127.0.0.1 --directory ./site
```

To reproduce all three shipped starter capsules from the checkout, run `bun scripts/build-starter-hub.ts ./site/hub`. Serve the resulting directory over HTTPS for public distribution.

## Open or clone a starter capsule

```sh
cap open http://127.0.0.1:8000/hub/systems-paper-reviewer.capsule --attach ./my-paper --to claude
cap pull http://127.0.0.1:8000/hub/systems-paper-reviewer
cap clone http://127.0.0.1:8000/hub/systems-paper-reviewer --attach ./my-paper --target claude
```

The attachment directory must already exist. Each attachment creates a fresh session identity, preserves the recipient's Git index and prints the exact resume command. For DSH, paste the printed `/cap open` command into the installed plugin to activate the teaching history in the attached workspace. The default conflict policy is `fail`. See [workflow sharing](WORKFLOW-SHARING.md) for backup and file-selection behavior.

## Wire layout

| Path under the Hub | Contents |
|---|---|
| `index.json` | Catalog in format `capsule/static-hub/1` (legacy `agent-go/static-hub/1` also accepted) with descriptors sorted by ref name. |
| `refs/<name>.json` | Format, ref name, image root, archive SHA-256 and exact archive byte count. |
| `bundles/<sha256>.capsule` | Full content-addressed `.capsule` archive (`CAPSULE1` magic), shared by refs pointing at the same image. |
| `<name>.capsule` | Direct named hard-link to the audited `.capsule` archive for single-GET `cap open <url>/<name>.capsule`. |

When pulling a named ref URL, the client fetches the descriptor, streams the archive into a temporary file, verifies byte length and SHA-256, and imports the complete graph matching the advertised root. When opening a direct `<name>.capsule` URL, the client streams the `.capsule` archive and verifies its `CAPSULE1` header, every SHA-256 object, and full graph reachability before publishing. Legacy `agent-go/static-hub/1` hubs serving `.agb` bundles remain fully readable. The [writable Registry](REGISTRY-PROTOCOL-V1.md) negotiates individual missing objects for incremental updates.
