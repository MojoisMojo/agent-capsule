# Capsule for Pi

Install `agent-capsule` with Pi’s package manager to get the `/cap` and `/capsule` slash commands inside any Pi chat:

```sh
pi install npm:agent-capsule
```

Restart Pi once after installing (or run `cap setup --pi` if you installed `agent-capsule` globally via `npm`). Built against Pi’s extension API (`>= 1.5.2`).

## Pick up a conversation from another tool

Type `/cap` (or `/cap recent`) in the chat to list recent finished conversations across Codex, Claude Code, DeepSeek Harness, and Pi, then grab one by number:

```text
/cap recent
/cap grab 1
```

Pi switches straight into the imported session with its tools pointed at that project folder. You can also pass a project folder directly (`/cap grab "~/work/paper draft"`) to pull in its latest finished session from another client, or attach a teammate’s archive to your current project (`/cap grab "~/Desktop/reviewer.capsule"`). If any file in the archive collides with an existing local file, Capsule stops without overwriting anything.

Same-machine grabs work against your original project directory in place. Portable packs automatically skip untracked virtual environments and build caches, and report any external symlinks they skipped.

To share your current workflow with a teammate, run `/cap export reviewer`. Capsule leaves private workspace drafts out by default, runs a secret and path check on the selected turns and project skills, and writes `~/Desktop/reviewer.capsule`—just skim the kept conversation text before sending it out.

Run `/cap setup` once (or `cap setup` from a terminal) to install companion chat skills so you can trigger handoffs with `$cap` in Codex and `/cap` in Claude Code.

## Inspect and pack a full snapshot

Before packing a large repo, run `/cap plan` to preview how many logical bytes and large files (`>= 64 MiB`) will be captured without writing any store objects (add `--resources DIRECTORY` if you want to include an external data folder).

`/cap plan --estimate-cas` goes a step further: it streams files through the sanitizer and content-defined chunker against your store to estimate exact new object bytes. Any `keep`, `rebuild`, `reference`, and `omit` rules you define travel inside the capsule—see [workspace policy](../../docs/WORKSPACE-POLICY.md).

```text
/cap pack travel
/cap status
```

`/cap pack` snapshots your workspace, native conversation tree, and active branch (defaulting to the current session ID when you omit a name). Running `/cap pack travel` again records a fast incremental update.

## Restore Elsewhere or Hand Off to Another Client

```text
/cap open travel /absolute/path/to/trip
/cap eject --to codex
```

`/cap open` materializes a clean copy under `trip/workspace` and switches Pi into the restored session. `/cap eject --to codex` (or `--to dsh`) keeps your current project folder in place, registers a native session in the target client, and prints how to open it.

## Branch Off an Experiment

```text
/cap fork experiment /absolute/path/to/experiment
```

Snapshots the current conversation under a new session ID and opens the copy in a separate workspace directory so you can explore an alternative approach without touching your main branch of work.

## Sync Across Stores and Machines

```text
/cap sync travel /shared/capsule-store
/cap open travel /absolute/path/to/continued --store /shared/capsule-store
```

`sync` transfers only missing content-addressed objects and updates the named ref in the destination store. Need to transfer and prepare a ready-to-run workspace + session file in one step? Use `migrate` (adding `--target dsh` or `--target codex` for cross-harness handoffs):

```text
/cap migrate travel /shared/capsule-store /shared/prepared-agent
```

## Storage Location & Extra Resources

Snapshots live in `~/.capsule/store` by default—override per command with `--store DIRECTORY` (quote paths with spaces) or globally via `CAPSULE_STORE`. Pass `--resources` whenever you want an extra dataset or reference folder bundled alongside the workspace:

```text
/cap pack travel --resources /absolute/path/to/project-resources
/cap help
```

Every `pack`, `open`, `fork`, `sync`, `eject`, and `migrate` operation is purely local and deterministic, using zero model requests.
