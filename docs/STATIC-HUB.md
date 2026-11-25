# Static starter Hub

A Hub serves audited full Agent Go Bundles over ordinary static HTTP. Each starter contains four authored teaching turns, a skill and a worksheet. The source dialogues and deterministic build are in [workflows.ts](../examples/starter-agents/workflows.ts) and [build-starter-hub.ts](../scripts/build-starter-hub.ts).

## Publish a directory

Select refs explicitly, or use a dedicated store containing only the refs to publish. Every selected image must pass the public sharing audit before the builder writes any ref. Add project-specific phrases with `--deny-terms FILE`.

```sh
agent-go hub build systems-paper-reviewer --store ./teaching-store --out ./site/hub
python3 -m http.server 8000 --bind 127.0.0.1 --directory ./site
```

To reproduce all three shipped bundles from the checkout, run `bun scripts/build-starter-hub.ts ./site/hub`. Serve the resulting directory over HTTPS for public distribution.

## Receive a workflow

```sh
agent-go pull http://127.0.0.1:8000/hub/systems-paper-reviewer
agent-go clone http://127.0.0.1:8000/hub/systems-paper-reviewer --attach ./my-paper --target claude
```

The attachment directory must already exist. Each clone creates a new session identity, preserves the recipient's Git index and prints a resume command. For DSH, paste the printed command into the installed plugin to activate the teaching history in the attached workspace. The default conflict policy is `fail`. See [workflow sharing](WORKFLOW-SHARING.md) for backup and file-selection behavior.

## Wire layout

| Path under the Hub | Contents |
|---|---|
| `index.json` | Catalog in format `agent-go/static-hub/1` with descriptors sorted by ref name. |
| `refs/<name>.json` | Format, ref name, image root, archive SHA-256 and exact archive byte count. |
| `bundles/<sha256>.agb` | Full content-addressed archive, shared by refs pointing at the same image. |

A client resolves the friendly URL locally. It requests the descriptor, streams the archive into a temporary file, checks length and digest, then imports a complete graph with the advertised root. A concurrent local ref change causes a compare-and-swap failure. The static client does not send registry credentials. The origin supplies the descriptor, so its authenticity depends on the origin and transport. Each successful pull downloads a full archive. The [writable Registry](REGISTRY-PROTOCOL-V1.md) negotiates individual missing objects for incremental updates.

The builder replaces individual descriptors and the catalog by rename after their bundles exist. Old immutable archives remain readable by clients that already fetched an older descriptor. An interrupted build holding the exclusive `.build.lock` can be retried after the operator confirms the writer has exited and removes that lock.
