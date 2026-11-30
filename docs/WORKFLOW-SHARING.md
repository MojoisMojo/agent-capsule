# Share a working conversation

A mentor can share the turns that taught an assistant how to review a paper. A student can open those turns in their own paper directory, keep their draft and continue with the same review checklist.

## Prepare the teaching session

In Pi or DeepSeek Harness, save a completed conversation, then select the turns that demonstrate the workflow.

```text
/cap save mentor
/cap distill mentor paper-review --turns 1,3-5 --include styles/review.sty
/cap inspect paper-review
/cap diff mentor paper-review
/cap audit-share paper-review
```

Turn numbers start at one and ranges include both ends. Pi uses the branch selected at capture time. Pass `--leaf ENTRY_ID` to choose a different branch present in the source image. Pi context edits contribute their final replacement content. DSH uses the saved effective message surface. Each selected turn needs a closed sequence of historical tool calls and results and a final assistant response.

Agent Capsule writes a new native transcript and a new portable view for the selected turns. Pi entries form a new parent chain. DSH turns contain closed native steps and tool events. Summaries can refer to a discarded discussion, so Agent Capsule builds the teaching transcript from the selected conversational entries. The source image digest in `workflow.source` records provenance. Publishing the template transfers only its own reachable graph.

By default, a tool result larger than 16,384 bytes is replaced with a byte count. Its historical call retains the arguments and file paths. The folded result records a verified shell exit code when the native event or provider frame identifies it. DSH can emit the same terminal line for an actual failure and for a successful process printing that line. Agent Capsule retains the line as an annotation and reports the exit status as unknown in that case. Set `--max-tool-output-bytes 4096` to change the threshold.

`inspect` counts DSH human turns on the selected native surface and Codex turns from its authored input events. In Codex this includes turns before a context compaction. `diff` also compares the effective Pi system prompt and reports changed skill files.

## Choose what travels

| Workspace mode | Captured files |
| --- | --- |
| `full` | Files accepted by the workspace policy. A regular save also preserves the supported Git state. |
| `skeleton` | Root `AGENTS.md` and `CLAUDE.md`, project skills under `.agents/skills`, `.pi/skills` and `.dsh/skills`, and paths explicitly added with `--include`. |
| `none` | An empty workspace tree. Project and captured resource skill packages travel in the resources plane. |

Save defaults to `full`. Distill defaults to `skeleton`. Each `--include` takes a relative file or subtree. Repeat the option for more than one path. Selected UTF-8 resource files in a distilled template use portable workspace and resource roots. Binary assets retain their bytes.

## Open the workflow in a student's project

```sh
cap bundle create paper-review --store ./mentor-store --public -o paper-review.capsule
cap bundle unbundle paper-review.capsule --store ./student-store --ref paper-review
cap load paper-review --store ./student-store --attach ./student-paper --target pi
```

In the receiving harness, the last command can also be run as `/cap load paper-review --store ./student-store --attach ./student-paper`. Agent Capsule creates a new session identity for each attachment and writes the recovery receipt into a separate state directory. By default this directory is a sibling of the project. Use `--into ../review-state` to name it. Keep the state directory on the project filesystem for atomic backups and installation.

| Conflict policy | Meaning |
| --- | --- |
| `fail` | Default. Preflight all files and stop if any destination file exists. |
| `backup` | Move each conflicting file into the sidecar's `backups/` under its original relative name. Install the image file and record both operations in `recovery.json`. A file/directory type conflict stops the attachment. |
| `skip-workspace` | Keep the recipient's files and install missing skill packages and project instructions. |

When attaching a full image, Agent Capsule relocates source paths in project instructions and captured skill files to the receiving directory. Other workspace files retain their captured bytes.

The receipt lists installed, skipped and backed-up paths. The receiving project keeps its Git history and index. Captured skill packages and relative resources are available through the host's project skill roots. Existing recipient skills have precedence during resource activation. Pi uses its normal project trust setting. A failed attachment or a cancelled native session switch rolls back the overlay.
