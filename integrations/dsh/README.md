# Capsule for DeepSeek Harness

Install the `agent-capsule` package as a DSH bundle. DSH installs its package, selects its Cordis patch, and registers `/capsule` and `/cap` (with `/go` kept as a backward-compatible alias) in the native command menu.

```sh
dsh plugin --profile tui add ./agent-capsule-1.0.0.tgz
```

Use the profile you normally launch. The package includes prebuilt JavaScript and the Capsule engine. For Desktop, quit the application before running the profile package command, then reopen it.

## Continue a conversation from another app

Type `/cap` in this chat to see recent completed conversations across Codex, Claude Code, DeepSeek Harness and Pi. Choose a number from the list, or enter a project path directly. Open the imported session in the project’s sidebar. The running Desktop plugin registers it as soon as the transfer finishes.

```text
/cap recent
/cap grab 1
```

Use `/cap grab "~/work/paper draft"` for a project, or `/cap grab "~/Desktop/reviewer.capsule"` to attach an archive to your current project. Capsule also accepts HTTP(S) links to a published capsule or Hub ref. A conflicting workspace file stops the attachment.

To share this conversation, enter `/cap export reviewer`. Capsule omits private workspace drafts by default and audits the selected conversation and skeleton before writing `~/Desktop/reviewer.capsule`. Review the conversation itself for private prose you did not intend to share.

Enter `/cap setup` once to install the companion skills in Codex and Claude Code. Use `$cap` in Codex or `/cap` in Claude Code to ask for a transfer. A standalone installation provides the same setup through `cap setup`.

## Pack tonight, open tomorrow

Run `/cap plan` before packing a large workspace. It reports selected logical bytes, exclusion counts and files at or above 64 MiB for review. It reads filesystem metadata and Git selection rules and creates zero image objects. `--resources DIRECTORY` also inspects the selected resource directory.

Path decisions include rule provenance and physical allocation. `/cap plan --estimate-cas` runs a streaming sanitized CDC scan against the selected store and estimates additional workspace/resource object bytes. Workspace `keep`, `rebuild`, `reference` and `omit` declarations travel with the capsule. [Workspace policy](../../docs/WORKSPACE-POLICY.md)

After completing a conversation turn, enter these commands in DSH:

```text
/cap pack paper
/cap open paper /new/path/paper-on-laptop
```

Open the session ID returned by `/cap open` from DSH's Sessions list. Its working directory is `/new/path/paper-on-laptop/workspace`. Your original conversation remains available in Sessions.

## Eject to another harness or fork a branch

```text
/cap eject --to codex
/cap fork reviewer-response /new/path/reviewer-response
```

`eject` saves the completed turn and prints the target resume command (`codex`, `claude`, `pi`, or `dsh`). `fork` saves under `reviewer-response`, assigns a fresh session identity, and opens an independent branch.

## Carry a capsule through a shared directory or SSH

```text
/cap sync paper /mounted/shared/capsule-store
/cap migrate paper /mounted/shared/capsule-store /new/path/paper-copy
```

`sync` copies missing content-addressed objects. `migrate` synchronizes a capsule and restores it into a fresh destination.

## Storage and resources

`/cap status` shows the session, workspace, and store. The store defaults to `~/.capsule/store` (falling back to `~/.agent-go/store` if present). All commands accept `--store /path/to/store`, and relative paths resolve against the receiving session's workspace. Quote paths containing spaces.

```text
/cap pack paper --resources /path/to/paper-skills
/cap help
```

The store must sit outside the captured workspace and resource directory. Pack/save runs through DSH's idle maintenance checkpoint and awaits the session persistence flush. Finish or cancel queued input before saving or loading. All commands perform deterministic local operations and make zero model requests.

## Runtime integration

The bundle uses DSH's public command registry, session persistence, Agent factory, and preset composition APIs. Restored sessions use the target workspace and mount the recorded preset through the host registry.

The integration is built against DeepSeek Harness `0.2.2-rc.3`, revision `39163dd30f703a79079e2d2446545cff3c453738`. The release build embeds the upstream MIT-licensed pi-ai context projector and its relative helpers. Host service packages resolve through DSH's installed runtime.
