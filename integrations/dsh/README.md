# Agent Go for DeepSeek Harness

Install the Agent Go package as a DSH bundle. DSH installs its package, selects its Cordis patch, and registers `/go` in the native command menu.

```sh
dsh plugin --profile tui add /absolute/path/to/agentmigration
```

Use the profile you normally launch. The checked-out project includes prebuilt JavaScript and the migration engine. For Desktop, quit the application before running the profile package command, then reopen it. DSH also accepts a release `.tgz` through this command and the Plugins interface.

## Save tonight, continue tomorrow

Run `/go plan` before saving a large workspace. It reports selected logical bytes, exclusion counts and files at or above 64 MiB for review. It reads filesystem metadata and Git selection rules and creates zero image objects. `--resources DIRECTORY` also inspects the selected resource directory.

Path decisions include rule provenance and physical allocation. `/go plan --estimate-cas` runs a streaming sanitized CDC scan against the selected store and estimates additional workspace/resource object bytes. Workspace `keep`, `rebuild`, `reference` and `omit` declarations travel with the image. [Workspace policy](../../docs/WORKSPACE-POLICY.md)

After completing a conversation turn, enter these commands in DSH.

```text
/go save paper
/go load paper /new/path/paper-on-laptop
```

Open the session ID returned by `/go load` from DSH's Sessions list. Its working directory is `/new/path/paper-on-laptop/workspace`. Your original conversation remains available in Sessions.

## Keep a working starting point

```text
/go fork reviewer-response /new/path/reviewer-response
```

The new session starts from the current conversation and workspace. Agent Go saves it under the reference `reviewer-response`, gives the branch its own session identity, and opens it for independent work.

## Carry an image through a shared directory

```text
/go sync paper /mounted/shared/agent-go-store
/go migrate paper /mounted/shared/agent-go-store /new/path/paper-copy
```

`sync` copies missing content-addressed objects. `migrate` synchronizes an image and restores it into a fresh destination. With `--target pi`, it prepares a Pi recovery directory and prints the image/store needed by Pi's `/go load` command.

## Storage and resources

`/go status` shows the session, workspace, and image store. The store defaults to `~/.agent-go/store`. All commands accept `--store /path/to/store`, and relative paths resolve against the receiving session's workspace. Quote paths containing spaces.

`save` captures the workspace and the durable DSH session, including its effective request projection. Add a specific resource directory when the workflow uses resources outside its workspace.

```text
/go save paper --resources /path/to/paper-skills
/go help
```

The store must sit outside the captured workspace and resource directory. Save runs through DSH's idle maintenance checkpoint and awaits the session persistence flush. Finish or cancel queued input before saving or loading. The commands perform deterministic local operations and make zero model requests.

## Runtime integration

The bundle uses DSH's public command registry, session persistence, Agent factory, and preset composition APIs. Restored sessions use the target workspace and mount the recorded preset through the host registry. DSH presents the created session through its normal Sessions interface.

The integration is built against DeepSeek Harness `0.2.2-rc.3`, revision `39163dd30f703a79079e2d2446545cff3c453738`. The release build embeds the upstream MIT-licensed pi-ai context projector and its relative helpers. Host service packages resolve through DSH's installed runtime.
