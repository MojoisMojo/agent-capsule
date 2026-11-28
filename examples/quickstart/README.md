# Try Capsule offline

From the repository or extracted package root, use an installed `cap` and Bun 1.4+ to run this example. It creates a completed Codex conversation, a mentor project, and a separate student manuscript in a temporary directory. The store and host state for the example stay inside that directory.

<!-- quickstart:begin -->
```sh
DEMO="$(mktemp -d "${TMPDIR:-/tmp}/capsule.XXXXXX")"
export CAPSULE_HOME="$DEMO/capsule" CODEX_HOME="$DEMO/codex" DSH_HOME="$DEMO/dsh" PI_CODING_AGENT_DIR="$DEMO/pi-agent"
bun examples/quickstart/setup.ts "$DEMO"
cap pack checkpoint --harness codex --session "$DEMO/rollout.jsonl" --workspace "$DEMO/project" --store "$DEMO/store"
cap open checkpoint --store "$DEMO/store" --into "$DEMO/restored" --to codex
cap fork checkpoint --store "$DEMO/store" --ref experiment
cap eject experiment --store "$DEMO/store" --to "$DEMO/peer" --into "$DEMO/pi" --target pi
cap distill checkpoint --store "$DEMO/store" --ref review --turns 1 --workspace-mode skeleton -o "$DEMO/review.capsule"
cap open "$DEMO/review.capsule" --store "$DEMO/peer" --attach "$DEMO/paper" --to dsh --on-conflict fail
```
<!-- quickstart:end -->

Inspect `$DEMO/restored` for the original project and `$DEMO/paper` for the student's own manuscript and its newly attached instructions. The distilled template excludes the mentor's private working notes.
