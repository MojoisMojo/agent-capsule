# Native coding migration benchmark

Ten small software-maintenance projects exercise the pinned Pi `90ed3e3` and DSH `39163dd` coding runtimes. Each project contains two independent defects, a staged source repair, an unfinished worktree repair, and behavioral tests. Tasks cover URL slugs, invoice totals, file extensions/query strings, role membership, range boundaries, HTTP status, CSV quoting, Gregorian dates, environment values and pagination; the executable definitions are in [cases.ts](cases.ts).

The source agent investigates with real native tools and checkpoints an initial repair. An un-migrated continuation and each restored continuation independently finish the remaining repair, add a regression test, run tests and inspect staged/worktree differences. The complete cohort runs Pi → Pi, Pi → DSH, DSH → Pi and DSH → DSH. No custom tools are registered. Pi activates `read`, `bash`, `edit`, `write`, `grep`; DSH activates `read`, `write`, `edit`, `grep`, `glob`, `bash`, `skill`. These are explicit coding profiles, including Pi's optional native `grep`.

Replay uses a scripted loopback provider with the actual tool executors, persistence, loaders and serializers. Live lets the real model choose calls. Each call is checked against the target request's actual JSON Schema; an unknown tool, invalid arguments, critical edit failure, missing workflow operation, failed test, changed Git status, or unequal homogeneous first request fails its route. Cross-harness requests intentionally carry the target's own system and catalog. Migration stages must leave the provider request counter unchanged.

```sh
CAPSULE_PI_RUNTIME=/path/to/pi \
CAPSULE_DSH_RUNTIME=/path/to/deepseek-harness \
bun benchmark/native-coding/run.ts --mode replay \
  --work-dir /path/to/private-scratch/native-coding \
  --output /path/to/private-scratch/native-coding-replay.json
```

Use `--mode live` with `CAPSULE_API_KEY` supplied to the trusted coordinator environment and optionally `CAPSULE_MODEL` (default `deepseek-flash`). The coordinator proxies requests; the harness/tool process receives a loopback endpoint and no provider credential. Every program runs inside srt with writes confined to its fixture and network confined to the local proxy. Run the coordinator outside another sandbox on macOS, so it can establish each srt boundary.

Every run gets a unique directory containing `report.json`, command output, actual HTTP requests/responses and call audits. `previousAttempts` retains prior reports in the same work directory. Keep that directory between attempts. A failed cohort is never replaced by selecting only its successful tasks. Model calls and tokens belong to investigation/continuation; migration itself is deterministic.

## Combined history, branches and skills

[complex-coding.ts](../probes/complex-coding.ts) creates 120 native investigation turns, two native compactions/surface replacements, five actual exploration branches and a selected non-tail branch. Pi also exercises two `context_edit` entries. Five project/resource skills form a four-edge dependency chain with a relative template and verifier script; a shadowed resource skill checks project precedence. Three distinct Todo states, file hashes, the active catalog and actual first HTTP payload are checked on all 20 restored branches. Replay finishes all four selected branches with native tools. Live uses the real model on those four branches and native reader replay on the other 16 branches.

```sh
CAPSULE_PI_RUNTIME=/path/to/pi \
CAPSULE_DSH_RUNTIME=/path/to/deepseek-harness \
bun benchmark/probes/complex-coding.ts --mode replay \
  --work-dir /path/to/private-scratch/complex-coding \
  --output /path/to/private-scratch/complex-replay.json
```

For Live, change `--mode` and provide the same coordinator-only environment credential. A passing selected continuation must read the skill chain and relative resources, use native edit and bash, run the verifier and tests, and inspect both Git differences. Source-history construction remains scripted in this combined profile; the continuation is the measured Live operation.

## Storage and installed commands

[git-pack.ts](../probes/git-pack.ts) builds a real high-entropy 256 MiB Git pack, saves/syncs/restores it, and verifies SHA-256, HEAD, index/worktree and `git fsck`. [native-commands-long.ts](../probes/native-commands-long.ts) invokes the distributed native `/cap` extension/plugin on 1,000-turn sessions in all four directions, including immediate save after import without an inference call. Both use a 768 MiB process-tree RSS watchdog with 25 ms sampling. SDK-owned session arrays and Agent Capsule's streaming spool boundary are reported separately.

```sh
CAPSULE_PI_RUNTIME=/path/to/pi \
bun benchmark/probes/git-pack.ts --work-dir /path/to/private-scratch/git-pack

CAPSULE_PI_RUNTIME=/path/to/pi \
CAPSULE_DSH_RUNTIME=/path/to/deepseek-harness \
bun benchmark/probes/native-commands-long.ts \
  --rounds 1000 --work-dir /path/to/private-scratch/native-commands
```

The [capability matrix](../../docs/MIGRATION-MATRIX.md) binds measured results to source hashes, harness revisions, platform, input complexity and individual assertions. [Tool dialect contracts](../../docs/BUILTIN-TOOL-DIALECTS.md) describe deterministic rewrites and host-specific audit records.

## Four-harness coding

Set the two pinned runtime directories, `CAPSULE_CODEX_BINARY` and `CAPSULE_CLAUDE_BINARY` to the actual executables, then run the existing srt coordinator with an external scratch directory:

```sh
bun benchmark/native-coding/run.ts --with-claude --mode replay --work-dir ../scratch/four-hosts
```

This runs ten maintenance projects in all sixteen directions using the built CLI. Claude 2.1.332 uses its Messages endpoint, native Bash, Read, Edit and Write. Call parameters are checked against the exact tools advertised on that request. Each restored continuation has an independent in-place control, staged-index and worktree assertions, real tool side effects and unit tests. The coding fixture supplies the same instructions in both native instruction filenames. The separate project-instruction probe covers a receiver missing its native file.

With an authorized DeepSeek credential in the coordinator environment, `--mode live --case slug` runs the three available paid target harnesses. The Claude source checkpoint and its in-place Claude control use scripted Messages responses. Anthropic target-side paid inference requires its own credentials and evidence.

### Paid continuations into Claude Code

For the four missing receiver-side runs, use the pinned binaries and runtime directories described above. Set `CAPSULE_ANTHROPIC_API_KEY` **only in the coordinator environment** from your secret manager. This profile calls the Anthropic Messages API and incurs inference charges. The default model is `claude-sonnet-4-6`. Set `CAPSULE_ANTHROPIC_MODEL` to select another available Claude model and record its identity in the results.

```sh
bun --no-env-file benchmark/native-coding/run.ts --with-claude --mode live --paid-claude-target --case slug --work-dir /tmp/capsule-claude-inbound
```

Pi, DSH, Codex and Claude each produce one native source checkpoint. Source and in-place controls use scripted responses. Only the four restored Claude Code continuations use paid inference. The coordinator accepts up to 12 Messages requests per target (maximum 4,096 output tokens per request) and forwards through a fixed HTTPS endpoint; each srt case receives its own loopback URL and dummy credential. Each target must fix the helper, execute tests, preserve staged and unstaged Git state and issue schema-valid native tool calls. The report includes upstream message/model IDs for successful requests and records route failures. Raw API receipts are private to the scratch directory. A fresh run creates a new directory. Successful offline fixture tests cover request framing and tool-call auditing. Paid results require the upstream receipts and successful task assertions from the run above. [Anthropic Messages streaming protocol](https://platform.claude.com/docs/en/build-with-claude/streaming)

To exercise the same four native receivers and request restrictions without credentials before a paid run, use:

```sh
bun --no-env-file benchmark/native-coding/run.ts --with-claude --mode replay --rehearse-claude-target --case slug --work-dir /tmp/capsule-claude-inbound
```
