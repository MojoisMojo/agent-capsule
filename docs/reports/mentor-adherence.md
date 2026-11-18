# Following a mentor's writing rules

The mentor taught three rules in conversation and then edited a private manuscript. The student attached a distilled image to a different paper and asked DSH to report a measured latency. The student's task contained none of the three rules.

We measure four different observations. The first captures the three teaching turns and their original acknowledgements on the wire. The second checks the actual document bytes produced by the first native edit. The third checks the final saved paragraph. The fourth compares the model's final chat response with the saved document.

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
