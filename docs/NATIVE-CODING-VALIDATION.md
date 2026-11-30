# Native Coding Migration Validation

End-to-end validation report for the native coding benchmark cohort (`2026-11-18`, macOS x64), measured against **Pi `1.5.2`** (`90ed3e3b14b58c48193a467e4d5af035570ce56d`) and **DeepSeek Harness `0.2.2-rc.3`** (`39163dd30f703a79079e2d2446545cff3c453738`) at engine baseline `e09e4c1b74ca1607f39f15cab0771501bf992c28` and probe baseline `db2ff233b888a3dd6c5d0367318c2d4910add32e`. Every JSON receipt binds its measured source tree via `sourceHashes` and `sourceDrift`.

- **Translation rules:** [Built-in tool dialects](BUILTIN-TOOL-DIALECTS.md)
- **Fixtures & runner commands:** [Benchmark guide](../benchmark/native-coding/README.md)
- **Full cross-platform ledger:** [Capability matrix](MIGRATION-MATRIX.md)

## 1. Ten Real Maintenance Tasks × Four Handoff Routes

Ten standalone repositories—covering URL slugs, invoice totals, file extensions & query strings, role membership, range boundaries, HTTP status codes, CSV escaping, Gregorian dates, environment parsing, and pagination—each contain two independent bugs: a staged fix in progress for bug #1 and an untouched bug #2 in another folder. In every case, the source agent investigates, edits, and stages bug #1 before checkpointing; both an un-migrated control session and each migrated session then have to finish bug #2, add a regression test, run the test suite, and inspect staged + working-tree Git diffs.

Every task runs across all four directions (`Pi → Pi`, `Pi → DSH`, `DSH → Pi`, `DSH → DSH`) using production SDKs with zero custom shim tools—Pi enables native `read`, `bash`, `edit`, `write`, and `grep`; DSH enables `read`, `write`, `edit`, `glob`, `grep`, `bash`, and `skill`.

- **Replay** feeds deterministic scripted provider responses; **Live** calls the real upstream LLM.
- Every emitted tool call is validated against the actual tool name and JSON Schema serialized in that target’s outgoing HTTP request, alongside mandatory `search` / `read` / `edit` / `write` / `shell` / `test` / `git diff` coverage, passing unit tests, Git state parity with the un-migrated baseline, zero unknown-tool errors, and zero critical edit failures. Same-harness routes also assert exact first-request payload equivalence after workspace path relocation.

| Mode | Completed Tasks | Passing Routes | Valid First Tool Calls | LLM Calls Used by Migration |
| --- | --- | --- | --- | --- |
| **Replay** | 10 / 10 | 40 / 40 | 40 / 40 | **0** |
| **Live** | 10 / 10 | 40 / 40 | 80 / 80 | **0** |

All `200` Replay continuation calls and all `290` Live continuation calls passed schema and behavioral verification with `0` unknown-tool or critical edit errors (`20/20` homogeneous first requests matched byte-for-byte in both modes, `sourceDrift=false`). Across source setup, un-migrated controls, and Live continuations, the harness SDKs made `544` external LLM calls while Capsule itself made `0`. *(One Live shell probe hit an expected `srt` stdin restriction on `diff -`, which the model cleanly worked around via Git blob hashes while preserving the diagnostic in history.)*
Receipts: [native-coding-replay.json](../benchmark/capabilities/native-coding-replay.json) · [native-coding-live.json](../benchmark/capabilities/native-coding-live.json)

## 2. 120-Turn Branching History, Compactions & 5-Skill Chains

A stress fixture combines `120` investigation turns, `5` exploration branches (checkpointing a non-tail branch), two native compactions/surface replacements per source (plus two Pi `context_edit` rewrites), and a `5`-skill dependency chain (`4` hops deep) ending in a relative template and an executable verifier—with a project-local skill intentionally shadowing a resource skill of the same name.

Both clients load skills through their real production loaders (`additionalSkillPaths` in Pi; `customSkillDirs` + project roots in DSH). Each of the `4` routes restores all `5` branches (`20` branches total), verifies skill shadowing, file hashes, active `Todo` folding, and cross-harness environment handoff on the outgoing wire payload, then completes the repair + verifier + test + Git workflow on the selected branch:

| Mode | Passing Routes | Restored Branches Verified | Selected-Branch Continuations |
| --- | --- | --- | --- |
| **Replay** | 4 / 4 | 20 / 20 | 4 scripted native-tool continuations |
| **Live** | 4 / 4 | 20 / 20 | 4 live-LLM continuations (`46/46` valid tool calls, `0` errors, `0` migration LLM calls) |

Receipts: [complex-replay.json](../benchmark/capabilities/complex-replay.json) · [complex-live.json](../benchmark/capabilities/complex-live.json)

## 3. 256 MiB+ Git Pack Streaming & 1,000-Turn `/cap` Plugin Probe

To verify bounded memory under large binary repos, the Git pack probe captures, syncs, and restores a `268,517,679`-byte high-entropy `.pack` file (`221` Gear CDC chunks, max chunk `4,029,403` bytes, `265` reachable objects, `0` unreferenced store objects) under a `768 MiB` RSS watchdog (`25 ms` sampling), passing both `git fsck` and `cap store fsck`:

| Stage | Wall Time (s) | Peak Process-Tree RSS (bytes) |
| --- | --- | --- |
| `save` | 6.219 | 107,495,424 (~102.5 MiB) |
| `sync` | 3.426 | 103,419,904 (~98.6 MiB) |
| `load` | 1.948 | 107,257,856 (~102.3 MiB) |

*(Standalone `git` fixture generation and `git fsck` peaked at `619,335,680` and `617,115,648` bytes respectively; see [git-pack.json](../benchmark/capabilities/git-pack.json).)*

Separately, the installed plugin probe drives real `/cap save` and `/cap load` slash commands across `1,000`-turn sessions (`1,001` tool calls per route) in all four directions—peaking at `326,225,920` bytes RSS (dominated by the host SDKs’ own in-memory `SessionManager` / `SurfaceManager` arrays, after which Capsule streams to CAS and disk spools) with `0` LLM calls and clean DSH strict-log validation ([native-commands-long.json](../benchmark/capabilities/native-commands-long.json)).

## 4. Sandbox Isolation, Provenance & Release Reproducibility

All generated commands and test cases run inside `srt 0.0.83` with writes restricted to the temporary fixture directory, a scrubbed environment, and loopback-only network access to a credential-holding proxy outside the sandbox. Every accepted benchmark cohort comes from a single frozen commit—never cherry-picked across runs—with earlier failed/retried runs preserved in [native-attempts.json](../benchmark/capabilities/native-attempts.json).

At baseline sign-off (`134` test files/cases, `910` assertions, `0` skips/failures), the `2,000`-round `> 256 MiB` streaming test completed in `99.556 s` (`300 s` budget), the 77-declaration catalog oracle booted in `4.131 s`, and the sandboxed release check rebuilt and verified all `38` published files byte-for-byte (`eb21c50db6d427e4ac267a0b56b1f997178a84e5193081e2bd45097b34b73c99`; see [native-validation.json](../benchmark/capabilities/native-validation.json)).
