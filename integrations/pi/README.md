# Agent Go for Pi

Install Agent Go through Pi's package manager, then use `/go` in a conversation. The package includes the migration engine and extension.

```sh
pi install /absolute/path/to/agentmigration
```

Restart Pi after installing. The integration uses Pi's extension API available in version 1.5.2.

## Save your working conversation

Use `/go plan` to inspect the current workspace's selected logical bytes and large files before saving. It reads filesystem metadata and Git selection rules and creates zero image objects. Add `--resources DIRECTORY` to inspect an extra resource directory. Files at or above 64 MiB appear in the review list.

Path decisions include rule provenance and physical allocation. `/go plan --estimate-cas` runs a streaming sanitized CDC scan against the selected store and estimates additional workspace/resource object bytes. Workspace `keep`, `rebuild`, `reference` and `omit` declarations travel with the image. [Workspace policy](../../docs/WORKSPACE-POLICY.md)

```text
/go save travel
/go status
```

This saves the current workspace, the native conversation tree and the selected branch. Running `/go save` without a name uses the current session ID. Repeating a named save records an incremental snapshot.

## Continue in a fresh workspace

```text
/go load travel /absolute/path/to/trip
```

Agent Go creates `trip/workspace` and opens the restored Pi session. Pi recreates its workspace-bound services for that directory, including its file tools and project instructions.

## Try another direction

```text
/go fork experiment /absolute/path/to/experiment
```

This captures the running conversation, gives the copy a fresh session identity and opens it in a separate workspace. Choose an unused saved name and destination directory.

## Transfer snapshots

```text
/go sync travel /shared/agent-go-store
/go load travel /absolute/path/to/continued --store /shared/agent-go-store
```

Sync copies missing objects and publishes the saved name in the target store. A shared folder or a separately transferred store directory can carry those objects to another device.

```text
/go migrate travel /shared/agent-go-store /shared/prepared-agent
```

Migrate transfers the image and prepares a workspace and session file. Start Pi with the printed session file using its `--session` option.

Use `--target dsh` to prepare a DSH-format session. In the receiving DSH installation, open the transferred image with `/go load` and the target store printed by the command.

## Storage and resources

The default image store is `~/.agent-go/store`. Every command accepts `--store DIRECTORY`. Quote paths containing spaces. `AGENT_GO_STORE` also selects the default store.

```text
/go save travel --resources /absolute/path/to/project-resources
/go help
```

`--resources` includes an additional data directory in the image. Workspace-local Pi resources follow Pi's normal discovery when opening the restored workspace. Additional global skills, extensions and model accounts use the receiving Pi installation's configuration.

Save, load, fork, sync and migrate run as local system operations with zero model requests.
