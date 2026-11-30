# Agent Capsule migration benchmark

The maintained suite contains 20 original questions from Letta Context-Bench, with their original synthetic filesystem data. Every question is exercised through Pi → Pi, Pi → DSH, DSH → Pi and DSH → DSH. The coordinator captures and restores real harness sessions through the Agent Capsule CLI.

## Source and difficulty

The source is Letta's 100-question filesystem-code suite at commit `21dc940c4e30ecb145d4db4f3db16d14c806b069`. Questions, ground truth and all ten data files are byte-identical to the pinned upstream files. SHA-256 hashes and source paths are recorded in `context-bench/provenance.json`. [Pinned source](https://github.com/letta-ai/letta-evals/tree/21dc940c4e30ecb145d4db4f3db16d14c806b069/letta-leaderboard/filesystem-agent)

The 100 questions carry 6 `easy`, 35 `medium` and 59 `hard` labels. Selection version 1 orders them by ascending difficulty label, ascending number of `required_files`, then ascending original 1-based line number. The first 10 form the easiest cohort and the last 10 form the hardest cohort. The easiest cohort contains 6 easy and 4 medium questions. The hardest cohort contains 10 hard questions. The last tie-breaker makes selection deterministic within the upstream difficulty groups. Published leaderboard scores describe models in aggregate, so this ranking uses the upstream labels and file dependencies.

Run the selection script against a clone that contains the pinned commit to reproduce the vendored inputs and selection.

```sh
bun benchmark/select.ts /path/to/letta-evals
bun benchmark/run.ts --verify
```

The original question text and answers are in `context-bench/source/filesystem_code.jsonl`. The selected case IDs, inputs, gold answers, cohorts and dependencies are in `context-bench/cases.json`. [Source attribution and Apache-2.0 license](NOTICE.md)

## Workload and checkpoint

The runtime fixture uses the actual Pi SDK and DSH Agent loop, session persistence, tool registry, and HTTP provider chain. DSH uses its official llm-pi-ai adapter. Each trial copies all ten original files into an isolated workspace and supplies the original question as a user turn.

`project_io` is a shared file-analysis tool implemented through each harness's normal registration API. It can inspect the first five records in a file, search text within parsed records, evaluate JavaScript joins over records parsed from the local files, and write `notes.txt` or `answer.txt`. Every model-generated computation starts in a fresh **srt OS sandbox**, with JSON-only input and a credential-free environment. The process can access only its disposable input directory, copied QuickJS runtime dependencies and system runtime files. Network access is denied. QuickJS WebAssembly inside that process adds a 64 MiB guest heap limit and a two-second guest deadline, with a ten-second process deadline. Missing or unavailable srt causes execution to fail. Host objects, filesystem APIs, network APIs and credentials are outside the guest interpreter. Numeric fields remain strings, matching the original text. The tool reads files from the current restored workspace each time. This shared tool defines the Agent Capsule adaptation of the filesystem tasks.

The initial investigation permits the first file read and a write to `notes.txt`. Computation and `answer.txt` are deferred to the continuation turn. The coordinator requires a successful read, a written checkpoint note and an absent answer file before capture. The harness is disposed and flushed at the completed turn. The image contains the original question, investigation messages, tool history, workspace, resource instructions, and native harness state. A runtime job receives only the case ID, original input, and initial filename. Gold answers stay in the coordinator.

Before continuing the source session, the coordinator restores the checkpoint into both target harnesses. It then continues the original and restored sessions with the same follow-up instruction. Each source harness therefore has one un-migrated baseline and two restored trials per case.

## Program execution boundary

Install development dependencies with `bun install`. macOS uses srt’s native sandbox backend. Linux requires the host dependencies listed in the [srt project](https://github.com/anthropics/sandbox-runtime), including bubblewrap and socat. Verify enforcement before running task programs.

```sh
bun scripts/verify-sandbox.ts /path/to/local-scratch/srt-proof.json
```

The probes check allowed scratch writes, denied external reads and writes, symlink containment, inherited child-process restrictions, absent parent environment values, blocked HTTP and raw sockets, timeout termination, and failure when the backend package is missing.

The trusted coordinator holds model authentication and grading data. It sends parsed synthetic records and an expression to the isolated computation worker. Worker dependencies are copied into a disposable directory, and model text travels as JSON on stdin. Each worker’s directory is removed after completion. The normal `bun run test` driver starts these workers through the same enforced entry point. Native installation tests can use `scripts/sandbox-test.ts` with explicit fixture and runtime paths. On macOS, keep the computation driver outside a second seatbelt sandbox so that srt can establish each worker’s sandbox.

The committed replay/live results below were collected before the srt addition and used QuickJS WASM isolation. Their historical records retain that execution setup. New reports include `programSandbox` and the sandbox/worker source hashes.

## Deterministic replay

For coding workflows using only Pi/DSH native tools, see the separate [native coding benchmark](native-coding/README.md). It covers ten maintenance projects in four directions, Replay and Live, plus combined history/branch/skill and installed-command profiles. The Context-Bench profile below retains its original shared `project_io` tool and answer-scoring contract.

```sh
CAPSULE_PI_RUNTIME=/path/to/pi \
CAPSULE_DSH_RUNTIME=/path/to/deepseek-harness \
bun benchmark/run.ts --mode replay \
  --work-dir /path/to/local-scratch \
  --output benchmark/results/replay.json
```

A loopback scripted provider produces an investigation file read and a post-restore note write. All session projection, persistence, CLI migration, provider serialization and file execution use the real runtimes. The replay checks the following properties for every case and route.

- The original question remains in the next actual HTTP request.
- Every original user/assistant message, tool call with parsed arguments, and paired tool result is retained in order in the next request. Target system/developer updates can be added around that conversation.
- All ten restored data files match the original SHA-256 hashes.
- The target successfully executes a write to the expected local artifact.
- A homogeneous restore has the same first HTTP request and complete replay request sequence after replacing only workspace/resources roots.

Replay writes a checkpoint continuation artifact. Original-question answer scoring is performed by the live trials.

## Storage pressure and cache recovery

The storage pressure probe is a separate deterministic profile. It creates 1GiB of real high-entropy bytes, a 100GiB sparse file with explicit omission, boundary-sensitive UTF-8 credentials and 2,000 native Pi rounds above the previous 256MiB IPC ceiling. Every stage executes in srt under an external process-tree RSS watchdog. The report records configured sampling, kernel RSS for the stage process, wall time, filesystem allocation, CAS transfer and integrity checks. Start with sufficient scratch space for source, two stores and recovery.

```sh
CAPSULE_PI_RUNTIME=/path/to/pi \
bun benchmark/probes/streaming.ts \
  --work-dir /path/to/local-scratch \
  --output /path/to/local-scratch/streaming-pressure.json
```

Separate regressions cover 64MiB prefix-insertion CDC, 10,000-round Pi/DSH projection, legacy v1 records and 32MiB cache recovery with actual next-tool execution in both harnesses. [Streaming architecture](../docs/STREAMING-ENGINE.md) · [Measured scale profiles](../docs/MIGRATION-MATRIX.md)

## Live model trials

Set `CAPSULE_API_KEY` in your local environment. `CAPSULE_MODEL` defaults to `deepseek-flash`. The key is passed to the inference runtime through its child-process environment.

Each runtime invocation permits up to 128 provider requests and has a four-minute coordinator deadline. Set `CAPSULE_REQUEST_LIMIT` to choose a different request budget. A failed attempt remains part of the experiment record when a case is repeated.

```sh
CAPSULE_PI_RUNTIME=/path/to/pi \
CAPSULE_DSH_RUNTIME=/path/to/deepseek-harness \
bun benchmark/run.ts --mode live \
  --work-dir /path/to/local-scratch \
  --output benchmark/results/live.json \
  --concurrency 2
```

The model performs the initial investigation, then separately finishes the original question from each un-migrated or restored checkpoint. Each trial writes a bare answer to `answer.txt`. The coordinator compares it with the original `ground_truth` using normalized exact match, ignoring case, whitespace, commas, currency symbols and terminal sentence punctuation. Raw final responses and written answers are retained in the result report.

Question-level annotations are maintained alongside the original inputs. Case `letta-fs-006` has an anchor owner with addresses in both Oklahoma and South Dakota. Considering the first listed state produces the original gold answer; considering the union produces another oldest maximum-vehicle owner. The original gold and strict scores are preserved, with both interpretations recorded in [annotations.json](context-bench/annotations.json).

Migration checks and task-answer scores are separate fields. For homogeneous migration, the first next-turn HTTP body is compared exactly after explicit root mapping. Later requests can vary as live inference generates fresh tool calls. For heterogeneous migration, the target uses its own prompt and tool declaration, while the checks observe original-question retention, data integrity and actual target tool execution.

Model requests occur during investigation and task continuation. Agent Capsule save/load operations use local deterministic workers and make zero model calls.

## Results and reproduction

- [Deterministic replay results](results/replay.json)
- [Live model results](results/live.json)
- [Replay after srt integration](results/replay-srt.json)

The srt integration at `a8954ed` passed a fresh 20-case, 80-route replay run, preceded by successful sandbox denial probes. The computation isolation regression also passed through the same enforced entry point. Replay uses scripted tool trajectories. The earlier live runs retain their original execution provenance.

The earlier 2026-11-15 run used Bun 1.4.4 on macOS x64 and the pinned harness revisions. Replay passed all 80 migration routes. Live trials used `deepseek-flash` with thinking disabled and temperature 0, and passed all 80 migration checks. Un-migrated task answers matched the original gold in 34 of 40 trials. Restored task answers matched in 71 of 80 trials.

| Live route | Migration checks | Original-answer exact match |
| --- | ---: | ---: |
| Pi → Pi | 20/20 | 17/20 |
| Pi → DSH | 20/20 | 18/20 |
| DSH → Pi | 20/20 | 18/20 |
| DSH → DSH | 20/20 | 18/20 |
| Easiest cohort, all routes | 40/40 | 38/40 |
| Hardest cohort, all routes | 40/40 | 33/40 |

The base batch used implementation `4b93554` and a 24-request runtime budget. The restored DSH continuation of `letta-fs-048` reached that budget. The entire case was repeated at `7019714` with 128 requests permitted, and all repeat outcomes were used regardless of answer score. The result retains the initial case in `previousAttempts`, the repeated implementation and code hashes in `retryRuns`, and a failed-previous-attempt count in the summary. The final table uses the completed repeat for that case.

Every report records the implementation revision, model mode, runtime, platform, source hashes, per-case outcomes, per-route migration checks, and live task-answer scores. Partial progress is written after each case. Raw native logs and HTTP payloads stay under the explicitly supplied scratch directory. Use `--case letta-fs-002` for a focused reproduction and `--concurrency 1` for serial execution.

Prepare the pinned harness runtimes as described in the [project README](../README.md). Validate the dataset and grading helpers with the regular test suite.

```sh
bun benchmark/run.ts --verify
bun run test test/benchmark.test.ts
```

## Add cases

Case IDs encode the original dataset line, so expanding a selection keeps existing identities stable. A new cohort should specify its source revision, reproducible ranking or sampling rule, data hashes, inputs and gold answers. Keep per-case migration results and task-answer results independently inspectable. New workload families can provide a runtime scenario while reusing the capture/restore coordinator and four-route matrix.
