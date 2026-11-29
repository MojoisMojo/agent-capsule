# Capsule for Pi

Install `agent-capsule` through Pi's package manager, then use `/capsule` or `/cap` (with `/go` kept as a backward-compatible alias) in a conversation. The package includes the Capsule engine and extension.

```sh
pi install npm:agent-capsule
```

Restart Pi after installing (or run `cap setup --pi` if you installed `agent-capsule` globally via `npm`). The integration uses Pi's extension API available in version 1.5.2.

## Continue a conversation from another app

Type `/cap` in this chat to see recent completed conversations across Codex, Claude Code, DeepSeek Harness and Pi. Choose a number from the list, or enter a project path directly. Pi switches to the imported session. Its tools operate in the project shown in the list.

```text
/cap recent
/cap grab 1
```

Use `/cap grab "~/work/paper draft"` for a project, or `/cap grab "~/Desktop/reviewer.capsule"` to attach an archive to your current project. Capsule also accepts HTTP(S) links to a published capsule or Hub ref. A conflicting workspace file stops the attachment.

Grabbing a local folder or list entry opens the original project in place. Portable captures skip untracked virtual environments and build caches, and report external symlinks they skipped.

To share this conversation, enter `/cap export reviewer`. Capsule omits private workspace drafts by default and audits the selected conversation and skeleton before writing `~/Desktop/reviewer.capsule`. Review the conversation itself for private prose you did not intend to share.

Enter `/cap setup` once to install the companion skills in Codex and Claude Code. Use `$cap` in Codex or `/cap` in Claude Code to ask for a transfer. A standalone installation provides the same setup through `cap setup`.

## Pack your working conversation

Use `/cap plan` to inspect the current workspace's selected logical bytes and large files before saving. It reads filesystem metadata and Git selection rules and creates zero image objects. Add `--resources DIRECTORY` to inspect an extra resource directory. Files at or above 64 MiB appear in the review list.

Path decisions include rule provenance and physical allocation. `/cap plan --estimate-cas` runs a streaming sanitized CDC scan against the selected store and estimates additional workspace/resource object bytes. Workspace `keep`, `rebuild`, `reference` and `omit` declarations travel with the capsule. [Workspace policy](../../docs/WORKSPACE-POLICY.md)

```text
/cap pack travel
/cap status
```

This packs the current workspace, the native conversation tree and the selected branch. Running `/cap pack` without a name uses the current session ID. Repeating a named pack records an incremental snapshot.

## Open in a fresh workspace or eject to another harness

```text
/cap open travel /absolute/path/to/trip
/cap eject --to codex
```

`/cap open` creates `trip/workspace` and opens the restored Pi session. `/cap eject --to codex` (or `claude` / `dsh`) registers a new session with the selected local host and keeps the current project in place. The reply tells you how to resume it.

## Try another direction

```text
/cap fork experiment /absolute/path/to/experiment
```

This captures the running conversation, gives the copy a fresh session identity and opens it in a separate workspace. Choose an unused saved name and destination directory.

## Transfer snapshots

```text
/cap sync travel /shared/capsule-store
/cap open travel /absolute/path/to/continued --store /shared/capsule-store
```

Sync copies missing objects and publishes the saved name in the target store.

```text
/cap migrate travel /shared/capsule-store /shared/prepared-agent
```

Migrate transfers the capsule and prepares a workspace and session file. Use `--target dsh`, `--target codex`, or `--target claude` to prepare a cross-harness session.

## Storage and resources

The default store is `~/.capsule/store` (falling back to `~/.agent-go/store` if present). Every command accepts `--store DIRECTORY`. Quote paths containing spaces. `CAPSULE_STORE` (or legacy `AGENT_GO_STORE`) also selects the default store.

```text
/cap pack travel --resources /absolute/path/to/project-resources
/cap help
```

`--resources` includes an additional data directory in the capsule. Pack, open, fork, sync and eject/migrate run as deterministic local system operations with zero model requests.
