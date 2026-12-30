# Moving an official Codex CLI session

Capsule reads a completed Codex rollout, captures the workspace and writes a resumable session under an isolated receiver-owned Codex home. A same-harness restore retains the upstream event stream. Pi and DeepSeek Harness imports construct target-native events from the effective conversation. Save, load and conversion complete locally.

## Runtime and source

The executable is pinned to `@openai/codex@0.135.0`, upstream commit `4daceea869704f9f35e0a3949fc34711ef978a4e`. The macOS fixture installed the official package with an isolated npm prefix and compared its executable against the SHA-256 of the native tarball member. [Official source](https://github.com/openai/codex/tree/4daceea869704f9f35e0a3949fc34711ef978a4e)

| Artifact | SHA-256 |
| --- | --- |
| Official launcher tarball | `58ad17eb08ad645c967abfcaa233be391a0bda432f9b3c9bcf4c6c66d0b8fba7` |
| Darwin x64 native tarball | `0d1413b2ef4114382cc185bc8adb44ebf146ed4aa8a8d69b097e5f5505e639e2` |
| Darwin x64 executable | `891916b913d584562c132428939bab58fd09c57d5c607ffd44ef7df8b68a2692` |
| Linux x64 native tarball | `015b01a54ed3495190bba391096791949b68c60e0f147a88c389a042cbaacbbf` |
| Linux x64 executable | `4f2033dede4ba85eafa504928d1fe089c1da2a21a2bfdad17f6e6c8c6fded6bb` |

## Codex Desktop checkpoints

Capsule admits structurally compatible Codex `0.x.y` rollouts, including dotted alpha, beta and rc versions. The Desktop regression uses synthetic records modelled on the observed `0.166.0-alpha.6` schema. It packs a linked checkout using its own working files, then restores the checkpoint to Codex, Pi, DSH and Claude. The physical Apple Silicon package receipt covers the earlier build at `4e9cdcf`. [Desktop regression](../../test/codex-desktop.test.ts) · [Physical receipt](../../benchmark/capabilities/darwin-arm64.json)

When registering a new conversation with the local Codex app, Capsule binds it to the receiving installation’s model provider. Paginated Desktop sessions keep part of their display history in the source app’s database. Capsule materializes the completed human and assistant messages as file-backed events for the new thread. The provider-facing rollout retains the saved tool calls and results. On the tested Desktop app-server, the file-backed conversation shows the original dialogue even when its history viewer omits an earlier shell card. The imported conversation gets its own ID, which can also be opened with `codex resume` from the receiving project. [Receiving adapter](../../src/harnesses/codex/receiver.ts) · [Installed Skill workflow tests](../../test/codex-skill-workflows.ts)

| Desktop record | How Capsule restores it |
| --- | --- |
| `additional_tools`, `configuration_update`, thread settings, token usage and world-state snapshots | Preserve the native record. The receiving harness supplies its tool registry and settings. |
| `agent_message` and `reasoning` | Keep inter-agent deliveries and encrypted blocks in native history. Carry readable reasoning in a reasoning block when the receiver supports it. |
| Provider `response_item.compaction` | Retain the opaque provider token. A rollout `compacted` record establishes the replacement-history boundary. |
| `session_meta.cwd` and `runtime_workspace_roots` | Search the Git worktree family and declared project roots. If only the declared project matches, capture that project and bind the restored Codex working directory to it. |

An unsupported prefix dependency, unpaired tool output or incomplete turn produces a diagnostic. The recovery receipt records the source version and the structurally validated compatibility tier. [Upstream Desktop response types](https://github.com/openai/codex/blob/rust-v0.166.0-alpha.6/codex-rs/protocol/src/models.rs)

## From rollout to next request

A rollout normally lives in `$CODEX_HOME/sessions/YYYY/MM/DD/rollout-<timestamp>-<thread-id>.jsonl`. Its first `session_meta` contains the UUID, version, source cwd and base instructions. The file then interleaves three kinds of state.

- `response_item` contains the model-visible messages, reasoning envelopes and paired function or custom tool I/O. Developer instructions and environment context are themselves messages. A custom patch carries raw patch text.
- `turn_context` records durable settings, including model, cwd and permission context. `event_msg` contains UI and turn-lifecycle events. The capture checks for unmatched calls and open turns at end of input.
- A `compacted` record with `replacement_history` resets the effective projected conversation. The native stream retains both sides of the boundary. A legacy readable summary can start the projected context when the replacement list is absent. An opaque replacement barrier or broken tool pair raises a named error before ref publication. [Rollout types](https://github.com/openai/codex/blob/4daceea869704f9f35e0a3949fc34711ef978a4e/codex-rs/protocol/src/protocol.rs)

Each Responses item carries one invocation. For Chat-style targets Capsule groups overlapping invocations in one assistant message, waits for all corresponding results, and spools early results to disk. A call arriving between two results stays in its open group. Source-only calls keep a paired historical tool record. Its compact result refers to the source archive.

The adapter reads JSONL by bounded record, writes spool files and retains outstanding call IDs until their results arrive. Same-harness restore preserves native record order and rewrites captured workspace and Codex-home references, including XML environment messages. An explicit fork receives a new UUID. A foreign-harness import encodes developer, user, assistant and tool messages into Responses items and records tool-dialect changes in the recovery receipt. Provider-specific reasoning metadata remains in the source archive. [Rollout adapter](../../src/codex-rollout.ts) · [Tool dialect contracts](../BUILTIN-TOOL-DIALECTS.md)

Codex discovers project instructions while assembling the next request. The native probe creates a Git workspace with a project-local `AGENTS.md` and checks its exact instruction in the HTTP request. It then resumes the relocated UUID by using the generated home, the restored workspace and the same receiver-controlled provider settings. [Native probe](../../benchmark/probes/codex-equivalence.ts)

### What appears in Desktop Chat

A Codex rollout stores human input, environment messages and inter-agent traffic. Capsule keeps that source history under the image’s normal credential-redaction policy. On a cross-harness restore it removes complete Desktop context packets from the receiving conversation. File mentions yield the accompanying question or an `@filename`. User answers from the Desktop question dialog survive. A quoted example, fenced XML or a project placeholder such as `<API_TOKEN>` stays in the conversation. Historical tool calls and results occupy native tool nodes. The recovery receipt holds the environment handoff and tool map. [Text projection](../../src/desktop-text.ts) · [Shell trace parser](../../src/harnesses/codex/shell-trace.ts)

A closed DSH v4 log can still contain a history that its provider cannot serialize. At DSH commit `39163dd`, `packages/llm/llm-deepseek/src/serialize.ts` buffers in-history system changes until the next assistant response or the end of the request. Its guard at line 87 requires the last emitted wire message to have role `user`, which also carries tool results. A Codex developer instruction between an assistant response and a tool invocation previously became a DSH system update in precisely that position. Capsule now reserves the initial system-prompt slot for DSH, closes turns at genuine user boundaries and lets DSH apply subsequent prompt updates. Foreign mid-dialogue prompt changes remain available in the source archive.

The regression imports a synthetic Desktop rollout through the real plugin into an initialized workspace. It reads DSH Chat’s own user and assistant projections, resumes the session, changes prompt sections and models, then checks the native tool’s file write. The pinned DeepSeek adapter sends real Messages requests to a scripted loopback endpoint. The test also submits an invalid history to that encoder and verifies its original error. [Desktop integration](../../test/desktop-pool-runner.ts) · [Provider and Chat assertions](../../test/deepseek-messages-host.ts)

For a conversation previously imported by an older build, install the updated plugin and import the original Codex session again. In DSH Desktop, use `/cap sessions -a` and `/cap grab <number>`. The new session has its own identity, so the previous import remains available to compare or recover later edits.

## Capture and resume

The paths below assume a completed session in `$ROLLOUT`, its original Git working directory in `$PROJECT` and an installed Codex CLI 0.135.0.

```sh
cap save --harness codex --session "$ROLLOUT" --workspace "$PROJECT" --store ./image-store --ref review
cap load review --isolated-state --store ./image-store --into ./restored --target codex
state=$(cd ./restored && pwd)
thread=$(bun -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1])).sessionId)' "$state/recovery.json")
(cd "$state/workspace" && CODEX_HOME="$state/state/codex" codex resume "$thread")
```

Configure the selected receiver's provider or sign in to its isolated Codex home before a live turn. Migration captures the native rollout and explicitly selected files. The receiver supplies authentication, model availability and executable tools.

## Teaching session export

Codex uses the user role for both submitted prompts and host-generated material such as the workspace environment. Distillation counts actual `event_msg.user_message` submissions. It re-emits complete selected turns, omits opaque reasoning ciphertext and unselected source records, and generates a fresh native UUID. The original image ID is a lineage label outside the template's reachable object graph. A `--deny-terms` audit can verify that a private draft phrase is absent from the exported closure.

## Comparing original and restored HTTP

A loopback Responses provider returns a fixed patch call, a fixed foreground shell call and assistant completions. The official executable parses those responses and executes the real tool implementations inside `srt`. The test captures the complete HTTP JSON body before each response. Source investigation creates `source.txt` with native `apply_patch`. Each receiver's next `exec_command` reads that file and creates `verified.txt`. The assertion compares file bytes and the resumed thread ID at every destination.

| Independent Darwin x64 and Linux x64 runs | Observed outcome |
| --- | --- |
| Restored model view after replacing workspace and Codex-home roots | Equal, including `instructions`, `input`, `tools`, model parameters and prompt cache key |
| Complete body with two independently initialized installations | Different in the installation UUID carried in `client_metadata.x-codex-installation-id` |
| Complete body with the same synthetic installation identity provisioned on both fixtures | Equal after the two path substitutions |
| Provider requests during save and load | 0 |
| Target file produced by native tool | `verified.txt` contains `SAPPHIRE` followed by LF |

The native request experiment uses deterministic Replay. The comparison includes the original failed XML-cwd round trip and the subsequent successful trials. The reference fixture distinguishes an install-scoped identifier from model-visible content and from the resumable session UUID. [Hash-bound evidence](../../benchmark/capabilities/codex-equivalence.json)

Reproduce in a fresh fixture directory. The sandbox allows the macOS `/etc` symlink so Codex can perform its managed configuration lookup. The script requires a loopback listener for its local provider.

```sh
root=$(pwd)
tools=$(mktemp -d)
output=$(mktemp -d)
npm install --prefix "$tools" --ignore-scripts --no-audit --no-fund @openai/codex@0.135.0
platform=$(node -p 'process.platform')
case "$platform" in
  darwin) triple=x86_64-apple-darwin ;;
  linux) triple=x86_64-unknown-linux-musl ;;
esac
binary="$tools/node_modules/@openai/codex-${platform}-x64/vendor/$triple/bin/codex"
bun scripts/sandbox-test.ts --local-network --read /etc --read "$tools" \
  --read "$output" --write "$output" -- bun "$root/benchmark/probes/codex-equivalence.ts" \
  "$binary" "$output/trial"
```

The command targets macOS and Linux x64 and uses the platform binary selected by the pinned launcher. Linux requires Bun 1.4.4 and the project sandbox backend. Point the sandbox process at a fixture-owned home and set `GIT_CONFIG_GLOBAL=/dev/null` if its launcher home restricts Git config access. Each run writes request bodies and its comparison summary beneath `trial`.

## What happens to a multi-file patch?

A Codex patch can add a file, edit two ranges, move the edited file and delete another file in one invocation. Codex emits one tool result for this group. A write failure can leave earlier changes on disk. On Pi and DSH, Agent Capsule represents the entire group with one native `bash` call carrying the original ID and its paired group result. A single Add File uses native `write`. The migration records historical invocations without executing them. The receiver executes a command only if a new turn requests it. [Codex parser](https://github.com/openai/codex/blob/4daceea869704f9f35e0a3949fc34711ef978a4e/codex-rs/apply-patch/src/parser.rs) · [Codex file operations](https://github.com/openai/codex/blob/4daceea869704f9f35e0a3949fc34711ef978a4e/codex-rs/apply-patch/src/lib.rs)

The native replay below starts each host from identical file bytes. A loopback provider supplies the call. Codex executes its official `apply_patch` tool, and the Pi SDK and DSH execute the exact tool arguments from their restored sessions. The probe compares all file names and SHA-256 digests against an independently declared result. It also checks the original result text, after normalizing the relocated workspace root, together with its ID and error flag. [Replay source](../../benchmark/codex/patch-host.ts) · [File expectations](../../benchmark/codex/patch-fixture.ts)

| Codex patch | Observed in Codex, Pi and DSH |
| --- | --- |
| Quoted heredoc around an add, two-hunk update with section and end-of-file anchors, move, and delete | Exactly three files remained. The moved file contained both edits. The original path and deleted file were absent. |
| First add followed by a write below a regular file | The first file remained on disk. The group returned an error. Its history retained one result and the recovery report recorded uncertainty about per-file outcomes. |
| First add followed by an update with missing context | Preflight stopped the group. Every source file kept its original bytes and the added file was absent. |

The reverse-direction probe uses Pi's simultaneous two-range `edit` and DSH's literal `replace_all`. Each native source reads the file, edits it and writes a second file. A fresh official Codex process executes the three `exec_command` invocations imported from that source against the same starting bytes. Each process completed all three operations. The resulting file sets and hashes matched. This experiment used deterministic Replay with zero external model calls. The evidence includes the native executable digest, exact upstream revisions, hashes of local changes to upstream package manifests, sandbox policies, request digests and prior runs. [Reverse replay](../../benchmark/codex/patch-reverse.ts) · [Evidence](../../benchmark/codex/patch-evidence.json)

From the product repository, supply two pinned checkouts with their runtime dependencies installed and a version 0.135.0 Codex executable. The coordinator creates a fresh run directory and launches each worker under `srt`. Use an output directory outside the product repository.

```sh
bun benchmark/codex/patch.ts "$OUTPUT" "$PI_CHECKOUT" "$DSH_CHECKOUT" "$CODEX_BINARY"
```
