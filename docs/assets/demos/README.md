# Terminal recordings

The 30-second loops use native tool calls and selected CLI JSON fields. Playback time is compressed. Wall times are rounded process measurements, including CLI startup. Byte counters measure CAS object bodies. Each transcript links to its raw-output SHA-256 identifiers in the portable receipts. [Capsule launch recordings](capsule-recordings.json) · [Original recordings](recordings.json) · [Quota and warm-path recordings](sprint-recordings.json)

## 4-Harness emergency relay

A Claude Code session hits HTTP 429 mid-task with dirty Git edits. cap eject hands the unanswered request and worktree to Codex CLI, Pi, and DeepSeek Harness with 0 LLM tokens.


**Rate limit hits mid-task**

```text
HTTP 429: Rate limit exceeded
M src/slug.ts · pending: Update part B & tests
```

HTTP 429 · Unanswered turn + dirty Git preserved.

**Eject into Codex CLI**

```sh
cap eject --to codex --into "$CODEX_OUT" --store "$STORE"
```

```text
"harness": "codex"
"notes": ["Recovered unanswered 429 request"]
```

86 ms · 0 LLM tokens · native rollout ready.

**Relay the Capsule to Pi**

```sh
cap pack relay --store "$STORE"
cap eject relay --to pi --into "$PI_OUT" --store "$STORE"
```

```text
"harness": "pi"
src/slug.ts · identical SHA-256
```

42 ms · 0 LLM tokens · AST tools rewritten.

**Finish in DeepSeek Harness**

```sh
cap eject relay --to dsh --into "$DSH_OUT" --store "$STORE"
```

```text
"harness": "dsh"
resume: /cap open relay
```

43 ms · 4 harnesses · 0 migration tokens.

## 1 GiB sub-second hot sync

Measured on a 1 GiB high-entropy file + 5,000 source files + 256 turns. Warm stat-cache skips unchanged 1 GiB Gear-CDC chunks completely.


**Initial 1 GiB + 5,000-file push**

```sh
cap save gate --store "$STORE"
cap push gate --ref gate --store "$STORE" --to "$URL"
```

```text
"transferredBytes": 1076252375
"transferredObjects": 11424
```

31.20 s · 1 GiB + 5,000 files · Gear-CDC indexed.

**Repeat save + push without edits**

```sh
cap save gate --store "$STORE"
cap push gate --ref gate --store "$STORE" --to "$URL"
```

```text
"transferredBytes": 0
"transferredObjects": 0
```

127.1 ms · 0 B uploaded · 0 B large-file re-read.

**Edit 1 file and append 2 turns**

```sh
cap save gate --store "$STORE"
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
/cap pack mentor --store ../cas --resources ../captured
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
cap open review.capsule --store student-cas --attach ./my-paper --to pi --into receipt
```

```text
"harness": "pi"
AGENTS.md · .agents/skills/citations
```

0 LLM tokens · paper.tex intact · warm taste ready.

## Cross-device sync

One GiB of deterministic high-entropy data, one edited source line, and 256 → 258 synthetic Pi turns. The macOS push used a loopback registry. Linux pulled its objects over an SSH-forwarded HTTP connection and executed native Pi read. The delta push sent 38,807 object bytes and 93,620 control bytes (132,427 HTTP request-body bytes).


**Push the first 256 turns**

```sh
agent-go push base --store cas --to "$REGISTRY"
```

```text
"transferredBytes": 1074093737
"transferredObjects": 1383
```

1 GiB dataset · macOS loopback HTTP registry · initial push.

**Change one line and add two turns**

```sh
agent-go push head --store cas --to "$REGISTRY"
```

```text
"transferredBytes": 38807
"transferredObjects": 9
```

13,851 ms · macOS push · 854/854 large-file chunks reused.

**Push the same head again**

```sh
agent-go push head --store cas --to "$REGISTRY"
```

```text
"transferredBytes": 0
"transferredObjects": 0
```

0 object bytes · idempotent repeat · HTTP control traffic remains.

**Pull the two-turn update**

```sh
agent-go pull head --from "$REGISTRY" --store cas
```

```text
"transferredBytes": 38807
"transferredObjects": 9
```

38,807 B · CAS object bodies · SSH-forwarded HTTP.

**Resume in the restored worktree**

```sh
agent-go load head --store cas --into desk --target pi
```

```text
"path": "retry.ts"
export const retryLimit = 3;
```

258 turns · Pi native read · restored source file.

## Mentor distillation

Two teaching turns survive. The private draft and the third turn are excluded. A second native Pi attach verifies the skill and both rules in its next request.


**Save the writing session**

```text
/go save mentor --store ../cas --resources ../captured
```

3 turns · two teaching turns + one private note.

**Keep the two teaching turns**

```sh
agent-go distill mentor --workspace-mode skeleton --turns 1-2 --store cas --ref style
```

```text
"sourceTurns": 3
"selectedTurns": [1, 2]
```

2 of 3 turns · skeleton workspace · private draft excluded.

**Scan the template before sharing**

```sh
agent-go audit-share style --store cas --deny-terms deny.txt
```

```text
"passed": true
"scannedObjects": 18
"findings": []
```

0 findings · built-in checks + private-draft deny term.

**Attach to an existing manuscript**

```sh
agent-go load style --store cas --attach ./my-paper --target pi --into receipt
```

```text
"harness": "pi"
AGENTS.md
.agents/skills/citations
```

22 B preserved · student_paper.tex · identical SHA-256.

## Claude quota failover

A native Claude Code session is interrupted by a scripted 429. Codex and DSH each resume independently from the same pending request. Paths are shown as shell variables.


**One change still pending**

```text
Update part A
Update part B and test the combined result
```

1 complete / 1 pending · Official CLI · scripted Messages.

**The next turn hits quota**

```text
HTTP 429
Fixture quota exhausted
```

Exit status 1 · Unanswered request persisted.

**Resume the pending fix**

```sh
agent-go migrate --to codex --into "$OUT" --store "$STORE"
```

0 migration requests · Native shell · fixture tests pass.

**Resume the pending fix**

```sh
agent-go migrate --to dsh --into "$OUT" --store "$STORE"
```

0 migration requests · Native shell · fixture tests pass.

## Warm incremental push

One macOS x64 loopback measurement per condition. A 1 GiB random file, 5,000 small files and 256 turns. Wall time includes save and push. Variables replace local paths and the ephemeral loopback port.


**Capture the first checkpoint**

```sh
agent-go save gate --store "$STORE"
agent-go push gate --ref gate --store "$STORE" --to "$URL"
```

90.29 s · 1,077,496,773 B in object bodies.

**Repeat without edits**

```sh
agent-go save gate --store "$STORE"
agent-go push gate --ref gate --store "$STORE" --to "$URL"
```

293.04 ms · 0 B in object bodies.

**Change one small file**

```sh
agent-go save gate --store "$STORE"
agent-go push gate --ref gate --store "$STORE" --to "$URL"
```

763.26 ms · 57,802 B in object bodies.

## Reproduce the artwork

From a repository checkout, run `python3 scripts/demos/render.py`. The renderer reads the recording manifests and regenerates the SVGs and both transcripts. It uses no external fonts, packages, network, or model. The [capture sources](../../../scripts/demos/) define the scripted native tools, inputs, and assertions.
