# Try Capsule Offline (No Accounts Required)

Want to see `cap` save, fork, translate across harnesses, and distill a mentor workflow without touching your real `~/.codex`, `~/.dsh`, or `~/.pi` directories—or spending a single API token?

With `cap` installed and Bun 1.4+ available, run this self-contained walkthrough from the repository (or extracted package) root. Everything stays inside a disposable `$DEMO` directory:

<!-- quickstart:begin -->
```sh
DEMO="$(mktemp -d "${TMPDIR:-/tmp}/capsule.XXXXXX")"
export CAPSULE_HOME="$DEMO/capsule" CODEX_HOME="$DEMO/codex" DSH_HOME="$DEMO/dsh" PI_CODING_AGENT_DIR="$DEMO/pi-agent"
bun examples/quickstart/setup.ts "$DEMO"
cap save -t checkpoint -w full --harness codex --session "$DEMO/rollout.jsonl" --workspace "$DEMO/project" --store "$DEMO/store"
cap load checkpoint --store "$DEMO/store" --into "$DEMO/restored" --to codex
cap fork checkpoint --store "$DEMO/store" --ref experiment
cap move --image experiment --store "$DEMO/store" --to pi --into "$DEMO/pi" --isolated-state
cap distill checkpoint --store "$DEMO/store" --ref review --turns 1 --workspace-mode skeleton -o "$DEMO/review.capsule"
cap load "$DEMO/review.capsule" --store "$DEMO/peer" --attach "$DEMO/paper" --to dsh --on-conflict fail
```
<!-- quickstart:end -->

Once it finishes, compare `$DEMO/restored` (the mentor’s full restored workspace, private notes and all) against `$DEMO/paper` (the student’s untouched manuscript, now equipped with the mentor’s distilled review turn and instructions—with `mentor-private.txt` cleanly left behind).
