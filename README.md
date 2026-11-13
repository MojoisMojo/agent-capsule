# agenti

Save an agent session as a content-addressed image, restore it in a new workspace, and continue working.

agenti captures native session history, the effective conversation view, workspace files, and selected resources. Its DSH and Pi adapters use the harness's own session projection. Migration commands perform local file operations with zero model calls.

## Setup

Install Bun 1.4.4 or later, then run from this checkout. [Bun](https://bun.sh)

```sh
bun install
bun run agenti --help
```

Capture uses an installed upstream source checkout supplied through `--runtime`. The integration suite uses DSH `0.2.2-rc.3` at `39163dd` and Pi `1.5.2` at `90ed3e3`. [DSH source](https://github.com/deepseek-ai/deepseek-harness/tree/39163dd30f703a79079e2d2446545cff3c453738), [Pi source](https://github.com/earendil-works/pi/tree/90ed3e3b14b58c48193a467e4d5af035570ce56d)

## Save and load

Wait for the session to become idle and flush its persistent state. Select the workspace and resource directory containing the instructions, skills, memory files, or configuration used by the session.

```sh
bun run agenti save \
  --harness pi \
  --runtime /path/to/pi \
  --session /path/to/session.jsonl \
  --workspace /path/to/project \
  --resources /path/to/session-resources \
  --store /path/to/images \
  --ref writing-agent

bun run agenti load writing-agent \
  --store /path/to/images \
  --into /path/to/restored
```

The target directory contains `workspace/`, selected `resources/`, native session state, and `recovery.json`. That descriptor records the session ID, resume path, path mappings, credential redactions, and import transformations.

For Pi, enter the restored workspace and pass the session path to `pi --session`. For DSH, point the JSONL persistence backend at the restored `state/` directory and resume the recorded session ID. Supply authentication through the target harness's normal configuration.

DSH captures accept plaintext and Zstandard-compressed v4 session files. Pi captures use v3 session files. `--leaf ENTRY_ID` selects a Pi branch while retaining the full native tree. An optional `--view FILE` supplies a runtime-exported context with a `messages` array for cross-harness projection. The restored `view.json` makes that context available to runtime integrations.

## Fork

A fork shares immutable objects and assigns a new native session identity on restoration.

```sh
bun run agenti fork writing-agent --store /path/to/images --ref experiment
bun run agenti load experiment --store /path/to/images --into /path/to/experiment
```

## Sync and migrate

Transfer a saved image to another filesystem store. Only missing objects are copied.

```sh
bun run agenti sync writing-agent \
  --store /path/to/images --to /mounted/target/images --ref writing-agent
```

Capture and synchronize successive persisted turn checkpoints while a session evolves. Watch mode retries while a log is between completed turns and publishes when the next checkpoint arrives.

```sh
bun run agenti sync \
  --harness pi --runtime /path/to/pi \
  --session /path/to/session.jsonl --workspace /path/to/project \
  --resources /path/to/session-resources \
  --store /path/to/images --to /mounted/target/images \
  --ref writing-agent --watch --interval 1000
```

`migrate` performs save, transfer, and restore in one command. Select the target harness to import an effective conversation into its native session format.

```sh
bun run agenti migrate \
  --harness pi --runtime /path/to/pi \
  --session /path/to/session.jsonl --workspace /path/to/project \
  --resources /path/to/session-resources \
  --store /path/to/images --to /mounted/target/images \
  --into /mounted/target/continued --target dsh
```

The target harness assembles its prompt and executable tool loadout when resumed. Cross-harness transformations are recorded in `recovery.json`.

## Image storage

SHA-256 objects hold directory trees, chunked files, segmented native logs, and individual projected messages. JSON image roots connect those objects. Named refs publish complete snapshots atomically with compare-and-swap conflict detection. Repeated saves reuse unchanged content, and repeated syncs transfer zero object bytes.

Workspace files preserve executable permissions and internal symbolic links. Git captures retain HEAD, objects, index, refs, reflogs, and active hooks together with tracked and nonignored untracked files. A linked worktree restores as a self-contained repository with its selected branch and staged state. Git authentication settings and URL credentials are removed, and common text credentials are redacted with counts reported in the image. Workspace contents, selected resources, and the native log all participate in the snapshot.

## Verification

```sh
bun run check
bun test
```

Run the upstream integration tests with prepared source checkouts.

In each upstream checkout, install its dependencies with `bun install --ignore-scripts`. For the Pi SDK runtime, prepare the model data from its `packages/ai` directory.

```sh
bun catalog/generate.ts --strict --data-only
```

For the DSH runtime, build its session-lock addon from the DSH checkout using Node with N-API development headers and a C compiler.

```sh
node --import tsx native/system/scripts/build.ts --host-addon-only
```

Then run from the agenti checkout.

```sh
AGENTI_PI_RUNTIME=/path/to/pi \
AGENTI_DSH_RUNTIME=/path/to/deepseek-harness \
bun test
```

The suite creates multi-turn sessions through the real harness loops, captures them through the CLI, restores into fresh directories, compares the next HTTP requests after explicit path mapping, and executes a file-modifying tool. It also checks forks, both cross-harness directions, object integrity, incremental transfer, credential redaction, and filesystem containment.

## License

MIT. See [LICENSE](LICENSE).
