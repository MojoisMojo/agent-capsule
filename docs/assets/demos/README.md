# Terminal recordings

The 30-second loops use native tool calls and selected CLI JSON fields. Save examples use current CLI syntax. Playback time is compressed. Wall times are rounded process measurements, including CLI startup. Byte counters measure CAS object bodies. Each transcript links to its raw-output SHA-256 identifiers in the portable receipts. [Capsule launch recordings](capsule-recordings.json)

## 4-Harness emergency relay

A Claude Code session hits HTTP 429 mid-task with dirty Git edits. cap move hands the unanswered request and worktree to Codex CLI, Pi, and DeepSeek Harness with 0 LLM tokens.


**Rate limit hits mid-task**

```text
HTTP 429: Rate limit exceeded
M src/slug.ts · pending: Update part B & tests
```

HTTP 429 · Unanswered turn + dirty Git preserved.

**Eject into Codex CLI**

```sh
cap move --to codex --into "$CODEX_OUT" --store "$STORE"
```

```text
"harness": "codex"
"notes": ["Recovered unanswered 429 request"]
```

86 ms · 0 LLM tokens · native rollout ready.

**Relay the Capsule to Pi**

```sh
cap save -t relay -w full --store "$STORE"
cap move --image relay --to pi --into "$PI_OUT" --store "$STORE"
```

```text
"harness": "pi"
src/slug.ts · identical SHA-256
```

42 ms · 0 LLM tokens · AST tools rewritten.

**Finish in DeepSeek Harness**

```sh
cap move --image relay --to dsh --into "$DSH_OUT" --store "$STORE"
```

```text
"harness": "dsh"
resume: /cap load relay
```

43 ms · 4 harnesses · 0 migration tokens.

## 1 GiB sub-second hot sync

Measured on a 1 GiB high-entropy file + 5,000 source files + 256 turns. Warm stat-cache skips unchanged 1 GiB Gear-CDC chunks completely.


**Initial 1 GiB + 5,000-file push**

```sh
cap save -t gate -w full --store "$STORE"
cap push gate --ref gate --store "$STORE" --to "$URL"
```

```text
"transferredBytes": 1076252375
"transferredObjects": 11424
```

31.20 s · 1 GiB + 5,000 files · Gear-CDC indexed.

**Repeat save + push without edits**

```sh
cap save -t gate -w full --store "$STORE"
cap push gate --ref gate --store "$STORE" --to "$URL"
```

```text
"transferredBytes": 0
"transferredObjects": 0
```

127.1 ms · 0 B uploaded · 0 B large-file re-read.

**Edit 1 file and append 2 turns**

```sh
cap save -t gate -w full --store "$STORE"
cap push gate --ref gate --store "$STORE" --to "$URL"
```

```text
"transferredBytes": 43486
"transferredObjects": 10
```

353.3 ms · 43,486 B delta · 1 GiB untouched.

## Mentor .capsule distillation

Distill teaching turns 1-2 into a portable review.capsule (excluding private turn 3 and unpublished files), pass audit-share with 0 findings, and open --attach onto a student manuscript in one command.


**Pack the live review session**

```text
/cap save -t mentor -w full --store ../cas --resources ../captured
```

```text
"ref": "mentor"
3 turns · 2 teaching rules + 1 private note
```

3 turns · 2 teaching turns + 1 private draft.

**Export turns 1-2 to review.capsule**

```sh
cap distill mentor --workspace-mode skeleton --turns 1-2 --store cas -o review.capsule
```

```text
"sourceTurns": 3, "selectedTurns": [1, 2]
review.capsule · magic CAPSULE1
```

39 ms · skeleton mode · private turn 3 excluded.

**Verify zero secret or draft leaks**

```sh
cap audit-share review.capsule --deny-terms deny.txt
```

```text
"passed": true
"findings": []
```

0 findings · credential + custom deny-term scan clean.

**Mount onto student manuscript**

```sh
cap load review.capsule --store student-cas --attach ./my-paper --to pi --into receipt
```

```text
"harness": "pi"
AGENTS.md · .agents/skills/citations
```

0 LLM tokens · paper.tex intact · warm taste ready.

## Reproduce the artwork

From a repository checkout, run `python3 scripts/demos/render.py`. The renderer reads the recording manifests and regenerates the SVGs and both transcripts. It uses no external fonts, packages, network, or model. The [capture sources](../../../scripts/demos/) define the scripted native tools, inputs, and assertions.
