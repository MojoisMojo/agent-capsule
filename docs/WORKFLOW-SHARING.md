# Sharing Workflows & Handling File Conflicts

Suppose you spent forty turns teaching an agent how to review a systems paper—what claims need numbers, how figures should be checked, and which phrasing habits to flag—while working on an unpublished draft. `distill` lets you pull out just the turns and skills that shaped the agent’s judgment, leave your private manuscript behind, and hand a clean `.capsule` to a student or teammate so they can attach it to their own folder without overwriting a single file.

## 1. Distill the Teaching Turns

Save a finished conversation in Pi, DeepSeek Harness, or via the CLI, then select the specific turns worth passing on:

```text
/cap save -t mentor
/cap distill mentor paper-review --turns 1,3-5 --include styles/review.sty
/cap inspect paper-review
/cap diff mentor paper-review
/cap audit-share paper-review
```

- **Turn selection (`--turns`).** Turn numbers are 1-based and ranges are inclusive on both ends (`1,3-5` keeps turns 1, 3, 4, and 5). Every selected turn must be complete—all historical tool calls paired with their results, ending in an assistant reply.
- **Branch & surface handling.** Pi snapshots default to the branch active at capture time (pass `--leaf ENTRY_ID` to pick another branch in the image; Pi context edits resolve to their final replacement text). DSH snapshots read from the saved effective message surface.
- **Clean provenance without summary leaks.** Because automatic conversation summaries can reference turns you chose to drop, Capsule rebuilds both the native transcript and the portable view strictly from the turns you kept—forming a fresh parent chain in Pi and closed step/tool lifecycles in DSH. `workflow.source` records the source image digest for provenance, while publishing or bundling `paper-review` transfers only the objects reachable from the distilled image itself.
- **Folded tool output.** Tool results over `16,384` bytes are folded down to a byte-count summary by default (`--max-tool-output-bytes 4096` adjusts the threshold), while keeping the original call arguments and file paths intact. When the native event or provider frame supplies a verified shell exit code, Capsule records it; if a harness prints an ambiguous terminal footer line that normal stdout could also produce, Capsule keeps the line as an annotation and marks the exit status `unknown` rather than guessing.
- **Inspecting before you send.** `inspect` counts human turns on the selected DSH surface and authored input turns in Codex (including turns that preceded a context compaction). `diff` compares two capsules side by side—including Pi’s effective system prompt and any changed skill files—and `audit-share` scans the resulting graph for credentials, private keys, or leaked host paths.

## 2. Choose Which Files Travel

| `--workspace-mode` | What gets bundled |
| --- | --- |
| `full` | Every file accepted by your workspace policy (plus Git state on a standard `save` / `pack`). Default for `save` and `pack`. |
| `skeleton` | Root `AGENTS.md` and `CLAUDE.md`, project skills under `.agents/skills`, `.pi/skills`, and `.dsh/skills`, plus any relative files or folders added with `--include` (repeatable). Default for `distill`. |
| `none` | An empty workspace tree—only project and resource skill packages travel in the `resources` plane. |

Inside a distilled template, UTF-8 instruction and resource files rewrite source workspace and resource paths into portable roots automatically, while binary assets keep their exact bytes.

## 3. Attach a Capsule to an Existing Project

Export an audited `.capsule` archive (the `--public` gate runs the share audit before writing any output bytes), then unpack and attach it on the receiving machine:

```sh
cap bundle create paper-review --store ./mentor-store --public -o paper-review.capsule
cap bundle unbundle paper-review.capsule --store ./student-store --ref paper-review
cap load paper-review --store ./student-store --attach ./student-paper --target pi
```

Inside Pi or DSH you can also run `/cap grab paper-review.capsule` (or `/cap load paper-review --store ./student-store --attach ./student-paper`). Each attachment mints a fresh session ID and writes its recovery receipt into a separate sidecar state directory—placed beside the project by default, or wherever `--into ../review-state` points (keep `--into` on the same filesystem as the project so staging and backups stay atomic).

| `--on-conflict` | How existing local files are handled |
| --- | --- |
| `fail` | **Default.** Preflights every incoming path first and aborts before touching disk if any destination file already exists. |
| `backup` | Moves colliding files into `backups/` inside the sidecar state directory under their relative paths, installs the capsule’s files, and logs both paths in `recovery.json` (file-vs-directory type mismatches still abort safely). |
| `skip-workspace` | Leaves all existing project files untouched and installs only missing skill packages and root instruction files. |

When attaching a `full` image, Capsule rewrites hardcoded source paths inside project instructions and skill files to match the receiving folder while leaving source code and binary files byte-identical.

The recovery receipt lists every installed, skipped, and backed-up path. Your project’s `.git` history and index remain untouched, bundled skills register under the client’s standard project skill roots (with your own pre-existing skills taking precedence on name collisions), and any failed attachment—or cancelled session switch—rolls its file changes back cleanly.
