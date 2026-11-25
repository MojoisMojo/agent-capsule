# Terminal recordings

The 30-second loops use native tool calls and selected CLI JSON fields. Playback time is compressed. Wall times are rounded process measurements, including CLI startup. Byte counters measure CAS object bodies. Each transcript links to its raw-output SHA-256 identifiers in the portable receipts. [Original recordings](recordings.json) · [Quota and warm-path recordings](sprint-recordings.json)

## Cross-harness relay

One slug fix, three native harnesses. A scripted provider drives the real tools. Both CLI migrations ran with model access closed.


**Patch the first module**

```sh
git grep -n normalizeTitle -- src
```

```text
*** Update File: src/slug/core.mjs
-  return text.trim();
+  return text.trim().toLowerCase();
```

1 hunk · Codex native patch · src/slug/core.mjs.

**Carry the checkpoint into Pi**

```sh
agent-go migrate seed --store cas --to peer --into to-pi --target pi
```

```text
"transferredBytes": 72005
"transferredObjects": 92
```

356 ms · wall clock · 0 migration LLM tokens.

**Finish the edit and add coverage**

```text
Successfully replaced 1 block(s) in lib/slug/format.mjs.
Successfully wrote to tests/regression.test.mjs
```

2 files · Pi native edit + regression test.

**Hand the test suite to DSH**

```sh
agent-go migrate next --store cas --to peer --into to-dsh --target dsh
```

```text
"transferredBytes": 4859812
"transferredObjects": 47
```

393 ms · wall clock · 0 migration LLM tokens.

**Run the tests and check Git**

```sh
bun --no-env-file test && git diff --check && git diff --stat && git diff --cached --stat
```

```text
 4 pass
 0 fail
Ran 4 tests across 2 files. [13.00ms]
```

4 pass · DSH native shell · 0 fail.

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

From a repository checkout, run `python3 scripts/demos/render.py`. The renderer reads both recording manifests and regenerates the SVGs and both transcripts. It uses no external fonts, packages, network, or model. The [capture sources](../../../scripts/demos/) define the scripted native tools, inputs, and assertions. Relay and teaching sessions ran inside srt against local fixture providers. The device workload records both sender and receiver CLI stdout hashes.
