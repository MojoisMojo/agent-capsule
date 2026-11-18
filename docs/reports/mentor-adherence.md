# Following a mentor's writing rules

The mentor taught three rules in conversation and then edited a private manuscript. The student attached a distilled image to a different paper and asked DSH to report a measured latency. The student's task contained none of the three rules.

We measure four different observations. The first captures the three teaching turns and their original acknowledgements on the wire. The second checks the actual document bytes produced by the first native edit. The third checks the final saved paragraph. The fourth compares the model's final chat response with the saved document.

## Release c9b50a88

Four Pi-to-DSH transfers and two native DSH controls were registered before the first model call. The teacher instructions, student request, model and decoding settings matched the earlier experiment. Each student received one request to edit the paper. The study included all six runs.

| Observation | Pi to DSH | Native DSH in place |
| --- | ---: | ---: |
| First student request contained all three rules and acknowledgements in order | 4/4 | 2/2 |
| Receiving requests retained all six messages throughout the task | 23/23 | 14/14 |
| First file change satisfied opening / exact term / unit | 4/4 · 3/4 · 4/4 | 2/2 · 1/2 · 2/2 |
| First file change satisfied all three rules | 3/4 | 1/2 |
| Final file satisfied all three rules | 3/4 | 1/2 |
| Student's pre-existing text remained intact | 4/4 | 2/2 |

The target instructions occupied the first system-role message in all six sessions. A trusted observer captured the paper bytes before each receiving HTTP request and after the last tool run. In each case the first change occurred after a single native edit. The SHA-256 of the last observation matched the saved file. One transferred session and one in-place control omitted the required term. Both final chat replies mentioned the term while their manuscripts still lacked it. In three sessions, one shell subcommand reported a permission error and exit code 1 despite the DSH wrapper returning a non-error tool result. All six manuscript edits applied.

All four migration operations made zero model calls, passed the public sharing audit and preserved the student file around the inserted paragraph. The sampled change from 0/4 to 3/4 first writes coincides with the change in system-message placement. Four transfers per build do not establish its effect on future model output.

[Registered release results, per-request paper hashes and tool receipts](../../benchmark/capabilities/mentor-live.json)

## Release 65325b92

| Observation | Pi to DSH | Native DSH in place |
| --- | ---: | ---: |
| First student request contains all three teaching turns | 4/4 | 2/2 |
| All three rules satisfied by the first edit | 0/4 | 1/2 |
| All three rules satisfied in the final file | 1/4 | 1/2 |
| Original student text preserved | 4/4 | 2/2 |

All 18 receiving requests across the four migrated sessions retained the three original rules and acknowledgements in order, including the request that produced each first edit. Every initial edit used the required opening and formatted the number correctly. The exact expression **session handoff** was missing from all four first edits. One run read the edited paragraph again and corrected it. All four final assistant replies mentioned the expected term, including the three runs where the final file still lacked it.

The receiving DSH requests represented the target host instructions inside a user-role system reminder after the teaching history. In-place DSH used a system-role message before the history. The replay scorer records these roles separately, matches every tool result to its issued call, and applies every native edit to the original student document to reproduce the final bytes. The independent control completed the same task in a single DSH session with freshly acknowledged teaching turns.

[Archived cohort, wire roles and native edit results](../../benchmark/capabilities/mentor-65325b92.json)
