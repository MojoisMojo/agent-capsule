# Native coding migration validation

This report records the native-tool validation profile dated 2026-11-18. It uses Pi `1.5.2` at `90ed3e3b14b58c48193a467e4d5af035570ce56d` and DeepSeek Harness `0.2.2-rc.3` at `39163dd30f703a79079e2d2446545cff3c453738`, on macOS x64. The core implementation baseline is `e09e4c1b74ca1607f39f15cab0771501bf992c28`; the benchmark and probe baseline is `db2ff233b888a3dd6c5d0367318c2d4910add32e`. Individual evidence files bind their measured code through `sourceHashes` and `sourceDrift`.

The [tool dialect specification](BUILTIN-TOOL-DIALECTS.md) defines the deterministic import contracts. The [benchmark guide](../benchmark/native-coding/README.md) provides the fixtures, runners and reproduction commands. The [capability matrix](MIGRATION-MATRIX.md) attaches each result to its measured profile.

## Ten maintenance tasks, four routes

The ten projects cover URL slugs, invoice totals, file extensions/query strings, role membership, range boundaries, HTTP status, CSV escaping, Gregorian dates, environment values and pagination. Each has two independent defects, a staged initial repair and an unfinished repair in another directory. The source agent searches, reads and edits the first defect, then checkpoints. An un-migrated baseline and each restored session finish the second repair, add a regression test, run tests and inspect both staged and working-tree differences.

Every project runs Pi → Pi, Pi → DSH, DSH → Pi and DSH → DSH. Pi explicitly enables its native `read`, `bash`, `edit`, `write` and optional `grep`. DSH registers its production `read`, `write`, `edit`, `glob`, `grep`, `bash` and `skill` plugins. Custom tool registrations are zero. The actual SDKs execute the calls, persist sessions and serialize provider requests.

Replay supplies scripted provider responses. Live lets the real model choose the next calls. The gate validates every emitted call against the tool name and JSON Schema in that target's actual HTTP request. Each route also requires search/read/local-edit/write/shell/test/Git operation coverage, passing behavioral tests, Git state matching the un-migrated baseline, zero unknown-tool errors and zero critical edit errors. Homogeneous routes compare the actual first request after root-path relocation; heterogeneous routes use the receiving harness's system prompt and tool catalog.

| Run | Completed tasks | Passing routes | Legal first tool calls | Migration model requests |
| --- | --- | --- | --- | --- |
| Replay | 10/10 | 40/40 | 40/40 | 0 |
| Live | 10/10 | 40/40 | 80/80 | 0 |

Replay validates all 200 restored-continuation calls; Live validates all 290, with zero unknown-tool or critical edit errors. All 40 routes in each mode pass behavioral tests, operation coverage and Git-state checks; all 20 homogeneous first requests in each mode compare equal. Live makes 544 external model requests across source investigation, un-migrated baselines and restored continuations. Migration makes zero. Both complete cohorts have `sourceDrift=false`.

Live retains one recoverable shell diagnostic error: srt rejects a `diff -` stdin check. The model completes the comparison using Git blob hashes, with the original error preserved. Replay evidence: [native-coding-replay.json](../benchmark/capabilities/native-coding-replay.json). Live evidence: [native-coding-live.json](../benchmark/capabilities/native-coding-live.json).

## Combined history, branches and skills

The combined fixture constructs 120 scripted native investigation turns, five real exploration branches and a selected non-tail branch. Each source has two native compactions or surface replacements; Pi additionally has two `context_edit` entries. Five project/resource skills form a four-edge dependency chain ending in a relative template and executable verifier. A project skill shadows a resource skill of the same name.

Both harnesses use their real resource loaders. Pi receives the captured resource skill directory through `additionalSkillPaths`; DSH's filesystem skill provider receives `customSkillDirs` alongside its project roots. The test checks discovery, selected file paths, precedence and content hashes. It then inspects the actual first provider payload for effective Todo state and, on heterogeneous routes, the environment handoff.

Each of the four routes restores all five branches. On the selected branch, continuation must read the skill chain and current source, use native edit and bash, run the verifier and tests, and inspect staged/worktree differences. The other four branches per route perform a native read and state checks. In the Live profile, source-history construction remains scripted, four selected-branch continuations use the real model and the other sixteen branches use Replay.

| Profile | Passing routes | Verified restored branches | Selected continuations |
| --- | --- | --- | --- |
| Replay | 4/4 | 20/20 | 4 native-tool replays |
| Live | 4/4 | 20/20 | 4 real-model continuations |

All 46 calls in the four selected Live continuations are legal, with zero tool errors. Each continuation satisfies the skill/resource, fresh-read-before-edit, test and Git assertions. Those continuations make 44 external model requests; migration makes zero. Evidence: [complex-replay.json](../benchmark/capabilities/complex-replay.json) and [complex-live.json](../benchmark/capabilities/complex-live.json).

## Large Git objects and installed `/cap` commands

The Git probe captures a real high-entropy pack of 268,517,679 bytes through the Git snapshot plane. Save/sync/load preserve its SHA-256, HEAD, index and worktree; `git fsck` and store `fsck` pass. The pack occupies 221 CDC chunks, with a maximum chunk of 4,029,403 bytes. Initial sync transfers 268,541,763 bytes across 265 reachable objects, and the resulting store has zero unreferenced objects.

| Stage | Elapsed seconds | Sampled process-tree peak RSS bytes |
| --- | --- | --- |
| Save | 6.219 | 107,495,424 |
| Sync | 3.426 | 103,419,904 |
| Load | 1.948 | 107,257,856 |

Git fixture creation and `git fsck` are measured separately; their process-tree peaks are 619,335,680 and 617,115,648 bytes. Each stage has a 768 MiB watchdog and 25 ms RSS sampling. [Git pack evidence](../benchmark/capabilities/git-pack.json)

The installed extension/plugin probe invokes actual `/cap save` and `/cap load` on 1,000-turn native sessions in all four directions. It also saves immediately after import, inspects the restored target catalog and validates 1,001 historical/continuation calls per route. All command stages make zero inference requests, DSH strict scanning passes, and the selected continuation reaches the restored workspace. The largest sampled process-tree peak is 326,225,920 bytes under the same 768 MiB watchdog. [Native command evidence](../benchmark/capabilities/native-commands-long.json)

Pi's SDK keeps `SessionManager` entries and materialized prompt arrays in memory. DSH keeps event/surface arrays and requires an event array at agent creation. These source-host interfaces grow with history. Agent Capsule's CAS capture, disk Spool and heterogeneous conversion stream records after those host boundaries. The reported SDK measurements include that distinction.

## Isolation, provenance and publication

Generated commands and programs execute inside srt `0.0.83`, with fixture-only writes, minimal environment and declared loopback access. A trusted coordinator outside the case holds the real provider credential. The harness receives a loopback endpoint and a dummy local credential. Replay makes no external model requests. Live investigation and continuation requests are recorded separately from migration's zero-request counter.

Each attempt retains a run ID, source hashes, raw provider payloads, native logs, tool audits and command output. The accepted result is a complete cohort from one frozen source snapshot. [Earlier failures and reruns remain indexed](../benchmark/capabilities/native-attempts.json); successful individual tasks are not assembled from different attempts. Portable evidence carries a hash linking it to the original report.

The complete regression suite passes 134 tests and 910 assertions, with zero failures or skips. Negative cases cover malformed argument JSON, invalid claimed successes, readable historical failures, unknown dangerous host tools, same-name custom overrides and long cross-boundary credential redaction with valid JSON and UTF-8. TypeScript and whitespace checks pass; all 83 measured source hashes match. The 2,000-round streaming regression checks both a native log and restored view larger than 256 MiB, completing in 99.556 seconds under its unchanged 300-second budget. The official catalog oracle boots all 77 declarations in 4.131 seconds.

The release check rebuilds the native entry points inside srt, installs the resulting package through the real Pi and DSH package/command paths, and checks all 38 published files byte for byte. The verified tarball SHA-256 is `eb21c50db6d427e4ac267a0b56b1f997178a84e5193081e2bd45097b34b73c99`. [Regression and release evidence](../benchmark/capabilities/native-validation.json)

The final capability check passes with 16 evidence records and 83 current source hashes. The existing Context-Bench regression also passes all 80 routes against 37 current source hashes. Seven portable reports verify their original report hashes; both READMEs retain the same 13 shell command blocks.
