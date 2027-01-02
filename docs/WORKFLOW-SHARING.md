# Sharing Workflows & Handling File Conflicts

Suppose you spent forty turns teaching an agent how to review a systems paper—what claims need numbers, how figures should be checked, and which phrasing habits to flag—while working on an unpublished draft. `save --share` lets you pull out just the turns and skills that shaped the agent’s judgment, leave your private manuscript behind, and hand a clean `.capsule` to a student or teammate so they can attach it to their own folder without overwriting a single file.

## 1. Select and Share the Teaching Turns

Save a finished conversation in Pi, DeepSeek Harness, or via the CLI, then derive a shareable image with the specific turns worth passing on:

```text
/cap save -t mentor
/cap save --from mentor --share -t paper-review --turns 1,3-5 -I styles/review.sty
/cap inspect paper-review
/cap diff mentor paper-review
/cap audit paper-review
```

- **Sharing preset (`--share`).** Starts with `-c text -w none -s auto -p remap`. You can override any of the four controls individually. Without `--turns`, text saves keep answered exchanges. By default, `--share` masks personal home directory names, Git remote links, and long hex IDs in the copied chat and audits the final contents (CLI groups remaining warnings and name conflicts into one confirmation; chat commands report warnings in the receipt). Explicit `-p` uses only that path mode.
- **Turn selection (`--turns`).** Turn numbers are 1-based and ranges are inclusive on both ends (`1,3-5` keeps turns 1, 3, 4, and 5). Every selected turn must be complete—all historical tool calls paired with their results, ending in an assistant reply.
- **Codex interruptions.** Ordinary `-c text` and `-c calls` saves keep earlier interrupted exchanges when the conversation continues. An automatic text share skips the interrupted task, including any instructions you added while it was running. Each submitted instruction keeps its original turn number for `--turns`.
- **Branch & surface handling.** Pi snapshots default to the branch active at capture time (pass `--leaf ENTRY_ID` to pick another branch in the image; Pi context edits resolve to their final replacement text). DSH snapshots read from the saved effective message surface.
- **Clean provenance without summary leaks.** Because automatic conversation summaries can reference turns you chose to drop, Capsule rebuilds both the native transcript and the portable view strictly from the turns you kept—forming a fresh parent chain in Pi and closed step/tool lifecycles in DSH. `workflow.source` records the source image digest for provenance, while publishing or exporting `paper-review` transfers only the objects reachable from the derived image itself.
- **Chat detail (`-c` / `--chat`).** Choose `text` (default with `--share`) to keep conversation text only, `calls` to include tool-call arguments without tool outputs, or `full` (default for ordinary saves) to retain complete tool results.
- **Inspecting before you send.** `inspect` counts human turns on the selected DSH surface and authored input turns in Codex (including turns that preceded a context compaction). `diff` compares two capsules side by side—including Pi’s effective system prompt and any changed skill files—and `audit <name|file>` (optionally with `--deny-terms <file>`) scans the resulting graph for credentials, private keys, or leaked host paths.

## 2. Choose What Travels

Four independent flags control what gets bundled:

| Flag | Values | What it controls |
| --- | --- | --- |
| `-c, --chat` | `text`, `calls`, `full` (default) | Conversation detail: text only, calls without results, or full tool output. |
| `-w, --workspace` | `none`, `used`, `git`, `all` | Workspace files: empty tree, files referenced by tools, Git delta (default in repos), or all allowed project files. |
| `-s, --skills` | `none`, `local` (default), `auto` | Project instructions and skills: omitted, local project skills, or local plus global skills read in the session. |
| `-p, --paths` | `keep` (default), `remap`, `mask` | Path handling: leave as-is, rewrite project and home paths to portable roots, or mask personal path details. |

Use repeatable `-I <path>` (`--include`) and `-X <path>` (`--exclude`) flags to add or omit project-relative paths even with `-w none`. Inside a derived template, UTF-8 instruction and resource files rewrite source workspace and resource paths into portable roots automatically, while binary assets keep their exact bytes.

## 3. Attach a Capsule to an Existing Project

Run `cap audit` on the derived image, export a `.capsule` archive, then unpack and attach it on the receiving machine:

```sh
cap audit paper-review
cap export paper-review -o paper-review.capsule
cap import paper-review.capsule --store ./student-store --ref paper-review
cap load paper-review --store ./student-store --attach ./student-paper --target pi
```

Inside Pi or DSH you can also run `/cap load paper-review.capsule --attach .` (or `/cap load paper-review --store ./student-store --attach ./student-paper`). Each attachment mints a fresh session ID and writes its recovery receipt into a separate sidecar state directory—placed beside the project by default, or wherever `--into ../review-state` points (keep `--into` on the same filesystem as the project so staging and backups stay atomic).

| `--on-conflict` | How existing local files are handled |
| --- | --- |
| `fail` | **Default.** Preflights every incoming path first and aborts before touching disk if any destination file already exists. |
| `backup` | Moves colliding files into `backups/` inside the sidecar state directory under their relative paths, installs the capsule’s files, and logs both paths in `recovery.json` (file-vs-directory type mismatches still abort safely). |
| `skip-workspace` | Leaves all existing project files untouched and installs only missing skill packages and root instruction files. |

When attaching an `-w all` image, Capsule rewrites hardcoded source paths inside project instructions and skill files to match the receiving folder while leaving source code and binary files byte-identical.

The recovery receipt lists every installed, skipped, and backed-up path. Your project’s `.git` history and index remain untouched, bundled skills register under the client’s standard project skill roots (with your own pre-existing skills taking precedence on name collisions), and any failed attachment—or cancelled session switch—rolls its file changes back cleanly.
