<div align="center">
  <p><a href="README.zh-CN.md">简体中文</a> · English</p>
  <img src="docs/assets/logo-mark.svg" width="64" height="64" alt="Agent Capsule">
  <h1>Move Your Agent Freely Across Any Harness!</h1>
  <p>Pick up mid-task across Claude Code, Codex, DeepSeek Harness, and Pi—without re-explaining context or losing uncommitted work.</p>
  <p><strong><a href="https://interoperable-context.org/letter">Interoperable Context</a>, done right</strong> — beyond static <code>AGENTS.md</code> and <code>SKILL.md</code>, carry the <em>living session itself</em> (history, tool trace, skills, and workspace) across harnesses with zero tokens.</p>
  <p>
    <a href="https://www.npmjs.com/package/agent-capsule"><img src="docs/assets/readme/package.svg" alt="agent-capsule package"></a>
    <a href="LICENSE"><img src="docs/assets/readme/license.svg" alt="MIT license"></a>
    <a href="docs/MIGRATION-MATRIX.md"><img src="docs/assets/readme/harnesses.svg" alt="Client coverage: Codex, Claude Code, DSH, Pi, Antigravity (see route matrix)"></a>
  </p>
  <img src="docs/assets/readme/en/hero-v3.webp" width="920" alt="The same dataset conversation open across desktop tools and a mobile client">
  <p><a href="docs/assets/demos/claude-to-codex-cli.mp4">Watch Claude Code hand a half-finished edit to Codex (20 seconds)</a><br>Native CLI output excerpts at original speed, with deterministic local model responses.</p>
</div>

<br>

<div align="center">
  <h2>With Capsule, You’re Never Tied to One Machine</h2>
  <p>Close your laptop and head out with friends—your pipeline picks up from its last checkpoint on the server while you check progress from your phone.</p>
  <img src="docs/assets/readme/en/scene-1-mobility.webp" width="920" alt="Yao leaves for barbecue as her dataset pipeline resumes on the server and she checks it from her phone">
</div>

<br>

<div align="center">
  <h2>Escape a Stubborn Model</h2>
  <p>Hit a rate limit or a model going in circles? Take the conversation, uncommitted edits, and hard-won context straight into another window and keep going.</p>
  <img src="docs/assets/readme/en/scene-2-escape.webp" width="920" alt="Yao helps Du move a systems-security discussion from Codex to DeepSeek Harness, where it picks up at his last question">
</div>

<br>

<div align="center">
  <h2>Pass On Your Craft!</h2>
  <p>“Can I borrow your agent?” Package the corrections and examples that taught your agent how you work so teammates can build on it in their own projects.</p>
  <img src="docs/assets/readme/en/scene-3-mentor.webp" width="920" alt="Du shares his original pipeline skill and the conversations that refined it with Zou">
</div>

---

## What is Agent Capsule?

**Agent Capsule** snapshots a live agent session—conversation history, tool calls, workspace edits, and active skills—into a single portable file: a **`.capsule`**.

- **Move between machines.** Pack a session on your laptop and open it on a workstation or remote server. Checkpointed pipelines resume right where they left off, and you can follow progress from a mobile client.
- **Switch harnesses mid-task.** When you hit a rate limit or want another model’s take on a bug or manuscript, carry your history, uncommitted changes, and earlier decisions into another client. The handoff runs locally and uses **zero model tokens**.
- **Share an agent like a file.** Distill the turns and skills that taught your agent how you review code or structure a paper into one `.capsule`. Teammates or students can attach it to their own project and keep building on it.

**Hit a rate limit in Claude Code?** In your project, run `cap eject --to codex` to pick up the last completed conversation in Codex. Pi and DeepSeek Harness can take over too. All four hosts have passed native-tool replay in both directions. Paid continuations cover Pi, DSH and Codex as receivers. [Results by route](docs/MIGRATION-MATRIX.md)

Older Claude Code sessions can travel too. For example, the official 2.0.9 client saved the conversation and tool results without saving the API request. Capsule restored that transcript into Codex and marked it `transcript-only` in the receipt. [What the receipt certifies](docs/reports/schema-compatibility.md)

**Using Antigravity?** This source release can export a conversation from its full desktop transcript to the other four hosts. [Antigravity formats and coverage](docs/reports/antigravity-migration.md)

## Why Agent Capsule?

After `SKILL.md`, what does an agent look like when it can actually accumulate experience and keep evolving?

Anyone who has written a static Skill from scratch knows the friction—and bending someone else’s static prompt to fit your own workflow is often even harder. Think back to the best session you’ve ever had with an agent. Maybe you started with a blank chat, maybe with a rough `SKILL.md`. Over thirty or fifty turns on a real problem, you filled in missing context, pushed back on a bad assumption, showed a counterexample, and explained what a good result looks like. By the end, the agent didn’t just know your rules—it knew *why* you threw out the first design and which edge cases you care about next.

**We believe a session shaped around real work and human feedback *is* the real Agent.** Static instructions state conclusions; a lived session preserves the judgment behind them—the exact pushback that changed an approach, the counterexample that drew the boundary around a rule. Hand-written prompts and automatic summaries flatten that texture away, even though in real work it keeps growing with every task you tackle.

That is why we built **Agent Capsule**. If `SKILL.md` is a `Dockerfile`, a **`.capsule` is `docker commit` for a working session**—taken right at the moment your agent has figured out how you work, freezing conversation, tool trace, skills, and workspace together into one portable image. Move it across clients, sync it across machines, or pass it to your team: **trained by one person, ready for many, and still alive for everyone who picks it up next**. When a student attaches a mentor’s review capsule, they inherit its standards on turn one—and keep teaching it with their own drafts and feedback from turn two onward.

**Maybe `.capsule` is what a Skill looks like once it comes alive.**

## Installation

Use macOS or Linux. On Windows, install Capsule and your CLI harnesses inside the same WSL2 distribution. Desktop profiles on the Windows side require a separate handoff. WSL2 has no dedicated test receipt yet.

### Install by Asking Your Agent (Recommended)

Paste this prompt into **Codex**, **DeepSeek Harness**, **Pi**, or **Claude Code**:

> Install `agent-capsule` globally with `npm install -g agent-capsule`, run `cap setup --json` and `cap doctor --json` to configure Capsule across my installed clients (Codex, DeepSeek Harness Desktop, Pi, and Claude Code), verify `store.valid`, and tell me if an open DeepSeek Harness or Pi window needs a one-time restart.

Non-interactive fallback rules (finding Node.js 22+ or Bun 1.4+, installing into a user-owned `npm` prefix on `EACCES`, and retrying against `npmmirror` on network timeouts) are documented in [INSTALL.md](INSTALL.md). If you cloned this repository to test bleeding-edge commits directly from source, run `bun run dev:install` from the repo root ([local checkout setup](INSTALL.md)).

### Install in a single app

| Where you work | How to enable Capsule |
| --- | --- |
| DeepSeek Harness Desktop | Open **Plugins → Add Plugin**, enter `agent-capsule`, and enable it in the **desktop** profile. |
| Pi | Run `pi install npm:agent-capsule`, then restart Pi. |
| Codex | Run `/cap setup` inside DSH or Pi, or run `cap setup --skills` from the CLI. Open a new Codex chat to use `$cap`. |
| Claude Code | Run `cap setup --skills`, open a new chat and type `/cap`. |
| Antigravity | From this checkout, run `cap setup --antigravity` and open a new chat to load the skill. |
| Terminal (CLI) | With Node.js 22+ and npm installed, run `npm install -g agent-capsule`, then `cap setup` and `cap doctor`. |

`cap setup` detects installed client profiles on disk even when `dsh` or `pi` isn’t on your shell `PATH`. If DSH Desktop reports a locked profile, quit the app once, run `cap setup --dsh-desktop`, and reopen it.

**Using the DSH CLI or Web UI?** With DSH and pnpm installed, run `cap setup --dsh-profile web`, then start `dsh --profile web`. Capsule registers incoming conversations through that profile's native workspace and session APIs. Setup chooses Web automatically on a CLI-only installation; `--dsh-desktop` selects the Desktop app. Restart an already running profile after updating its plugin.

## Usage Guide

### Start in your terminal

Run `cap`. Choose a conversation directly, or narrow the list with separate **Client**, **Project** and **Title** filters. Typing in the conversation list searches titles and first messages; the client and project filters stay active until cleared. Client filters accept short names such as `dsh`. An unmatched client or project search stays open for correction; use the arrow keys to select All or Back explicitly. Each result shows its client, project and native title when available. No session IDs to look up.

Choose the destination client and confirm its project folder, which defaults to the source project. At confirmation, press `p` to choose another discovered receiving project. **Back to conversations** returns to the source list with your filters and selection intact. The completion screen offers to open supported clients directly or copy the full continuation command. Leaving that screen, or a failed Open or Copy action, keeps the imported conversation and printed command. DSH imports waiting for its plugin show the project and conversation title to open.

Compacted conversations can show fewer messages in the destination. The preview reports effective messages and retained native archive records separately; the destination model continues from the effective context.

The current repository build also offers **Move several matching conversations…**. Choose individual conversations, the most recent 5 or 10, or all matching conversations from one project and client. Local batches move history and skills into the source project or another existing project; business files stay in their current projects. Each conversation gets its own result, and the completion screen gives a saved manifest for resuming or retrying failed items.

For one conversation, **Continue on another machine over SSH** lets you choose the receiving client, project and file scope. It remembers the last successful destination and offers to open over SSH or copy the complete command when available. Leaving the completion screen preserves the imported conversation. Both machines need Capsule installed; no session ID is required.

| Action | Command |
| --- | --- |
| Choose a conversation and switch clients | `cap` |
| Connect installed clients | `cap setup` |
| Choose a conversation and save a private `.capsule` backup | `cap save` |
| Choose a destination for a file or direct HTTP(S) URL | `cap load session.capsule` |

The menus require an interactive terminal. For scripts, pass the destination explicitly, for example `cap load session.capsule --attach . --to pi --json`. State and restored checkpoints default to `~/.agentcapsule/`; `CAPSULE_HOME` and explicit `--store` paths remain available. `cap --help` shows the short guide; `cap --help --all` lists advanced commands.

If a capsule conflicts with files in the receiving project, the menu offers to import history and missing skills while keeping its files, choose another project, or cancel. Retries use the same imported snapshot. A receiving directory replaced during confirmation must be selected again.

**Trying Capsule with one client?** Download the four-turn [systems paper reviewer](docs/samples/systems-paper-reviewer.capsule). It carries an example review, a correction and a worksheet. From the project you want to review, run `cap load` and choose the downloaded file, then select Codex, Pi or DSH. You can also pass a file path or a direct HTTP(S) `.capsule` URL after `cap load`. [Browse all three starter capsules](docs/index.html#starters)

### In DeepSeek Harness Desktop

**Pick up work you started in Codex or Pi.** Type `/cap` (or `/cap recent`) in the DSH chat box to list your recent conversations across local tools along with their project folders. Run `/cap grab 1` to pull in the top entry, or pass a folder directly with `/cap grab "~/work/paper draft"` to grab the latest finished session from that directory. Once the import receipt appears, expand that project in the left sidebar and click the new session—it points straight at your existing project folder, so your next edit modifies the same files on disk.

<p align="center"><img src="docs/assets/readme/en/usage-dsh-grab.webp" width="920" alt="DSH lists the recent Codex paper review and its project path, with /cap grab 1 ready in the composer"></p>

**Export a workflow for a teammate.** Wait for the current turn to finish, then run `/cap export my-reviewer`. Capsule strips out private workspace clutter, keeps your project instructions and skills, checks for leaked secrets, and writes `~/Desktop/my-reviewer.capsule`. Skim the kept turns before sending the file to make sure no private context stayed in the chat. If you want a full private backup that includes all of your project files, use `cap pack` from the CLI below.

**Attach a teammate’s capsule to your own project.** Open **your own project folder** in DSH and run `/cap grab ~/Downloads/team-agent.capsule` in the chat. The imported history shows up as a new session under your project, alongside any bundled skills or instruction files. If a file would collide with something already in your folder, Capsule stops immediately instead of overwriting your work.

**Hand the current DSH session off to another tool.** Run `/cap eject --to codex` or `/cap eject --to pi`. Your project files stay right where they are—just switch over to the target app and open the transferred conversation from the sidebar (or with the resume command printed in the reply).

<p align="center"><img src="docs/assets/readme/en/usage-dsh-share.webp" width="920" alt="The DeepSeek Harness command input and receipt for an audited workflow export"></p>

### In Codex Desktop and CLI

Open Codex inside your project directory and mention `$cap`, `$capsule`, or Capsule in plain English. Here are the four everyday workflows:

| What you ask in Codex | What happens |
| --- | --- |
| **“$cap move this conversation and workspace to DeepSeek Harness.”** | Capsule snapshots everything up through the last finished turn, leaving your handoff message out of the history. If DSH Desktop is running with the plugin enabled, click the new session under the same project in DSH’s sidebar; if the reply says **queued**, launch DSH with the plugin enabled and it will appear automatically. |
| **“$capsule bring my latest Pi conversation for this project into Codex.”** | The Skill finds the latest finished session for this folder in Pi (or DeepSeek Harness, if you ask for DSH) and brings it in as a new Codex thread in the same project. |
| **“Use Capsule to save this conversation to my Desktop.”** | Writes a full private snapshot—conversation plus project files—to `~/Desktop/my-work.capsule` by default. If you plan to send it to someone else, ask Capsule to distill the teaching turns and run a share audit first. |
| **“$cap attach ~/Desktop/team-agent.capsule to this project.”** | Attaches the capsule into your current folder and creates a fresh Codex conversation. If any bundled file conflicts with an existing local file, Capsule names the path and aborts without touching your files. |

**Where to pick up in Codex.** In Codex Desktop, open the project and click the newly imported thread in the session list (reopen the project if the sidebar hasn’t refreshed yet). In the CLI, run `codex resume SESSION_ID` from the project folder using the ID printed in the reply. Your original Codex chat stays untouched.

**When to trigger a handoff.** Finish at least one real turn of work first. Reading the Skill, listing sessions, or fixing a typo in a Capsule command can all happen inside the handoff turn itself—but if the agent also edited project files during the current turn, let it finish replying and send the handoff request as a separate message so those edits and their explanation travel together.

<p align="center"><img src="docs/assets/readme/en/usage-codex.webp" width="920" alt="A Codex CLI handoff request beside the imported paper review in the DSH workspace sidebar"></p>

### In Pi

Once the extension is installed, type `/cap` in Pi to browse recent sessions by number, title, and folder, then run `/cap grab 1` to switch straight into the imported conversation with tools bound to that project. If you dismiss the immediate switch prompt, you can open the session anytime via Pi’s `/resume`.

Run `/cap export my-reviewer` to write a share-audited capsule to `~/Desktop/my-reviewer.capsule`, or `/cap grab ~/Downloads/team-agent.capsule` to attach a teammate’s capsule to the project you currently have open.

### From Antigravity Desktop or CLI

Use this repository build and run `cap setup --antigravity` once. In a new Antigravity chat, type `/cap` and ask it to find a completed conversation from your project. Select the title you recognize, then ask to save it to your Desktop or continue it in DeepSeek Harness. Capsule reads the full transcript that Antigravity wrote locally. To hand off the current chat, ask “Move this chat to DSH.” The Skill uses the most recent completed turn. Google’s CLI 1.5.20 handed a chat to Pi using its own workspace index. The local SDK was tested separately with a fixture index. The session list explains when the available records are incomplete.

To use a shared workflow **inside** Antigravity, run `cap open team.capsule --to antigravity --attach .` in your project. Open a new chat there to use its project skills, rules and a bounded excerpt of up to six recent messages. The original sidebar history stays in its source client. The [adapter report](docs/reports/antigravity-migration.md) records the file formats and the checks run so far.

### CLI quick reference

Use `cap` for the interactive flow above. To script a handoff to DSH, run these two commands inside a project folder to list its sessions (including linked Git worktrees) and transfer the latest finished one:

<!-- quickstart:begin -->
```sh
cap sessions
cap eject --to dsh
```
<!-- quickstart:end -->

| Goal | Command |
| --- | --- |
| Save a full private snapshot before switching machines | `cap save paper -o ../paper.capsule` |
| Attach a copied `.capsule` file into the current project and open in Pi | `cap load ../paper.capsule --attach . --to pi` |
| Move all Codex conversations from the current project to Pi (repository build) | `cap migrate --harness codex --to pi --all` |
| Preview the latest five Codex conversations for Claude (repository build) | `cap migrate --harness codex --to claude --last 5 --dry-run --json` |
| Sync the `paper` snapshot over SSH, sending only missing chunks | `cap sync paper --to ssh://workstation/srv/capsules --ref paper` |
| Choose a conversation and migrate directly into Pi on another machine (repository build) | `cap migrate --pick --ref handoff --to ssh://workstation/srv/capsules --target pi --into /srv/project` |
| Open that synced snapshot inside the project folder on the workstation | `cap open paper --store /srv/capsules --attach . --to pi` |
| Distill just turn 1 for sharing, without any workspace files | `cap distill paper --turns 1 --workspace-mode none --public -o ../lesson.capsule` |
| Scan a `.capsule` archive for secrets or private paths before sending | `cap audit-share ../lesson.capsule` |
| Check client integrations and local store health | `cap doctor --json` |

For SSH sync, install Capsule on both machines and swap `workstation` and `/srv/capsules` for your SSH host and a writable absolute store path. Same-machine handoffs reuse your project directory in place; portable packs bundle project files while skipping untracked virtual environments (`node_modules`, `.venv`) and build caches by default. See the [offline walkthrough](examples/quickstart/README.md) and [workspace policy](docs/WORKSPACE-POLICY.md).

SSH `migrate` publishes into the receiving machine's own client profile. An existing project keeps its business files; a new project receives the selected workspace. The result reports native registration status and prints the next step. Pi continuation commands reuse the receiving profile, including on retry. Use `--isolated-state` for a separate restore without native registration; isolated Pi restores use the profile of the terminal that opens them. `--from SSH_URI` receives an already saved snapshot; save any continued remote conversation before bringing its new history back.

SSH continuation commands use the receiving client's absolute launcher and the required Node directory for Pi or Claude. A retry whose receiving project has moved or disappeared stops for review and preserves the existing native conversation. Single local migrations create independent conversations; SSH retries and batch resumption reuse their published targets.

Single local migrations also accept `--into PROJECT`: an existing project receives history and missing skills, keeping its files and rules; a new directory receives the selected workspace. Capturing skills for another project respects source Git exclusions. For a local Store destination, give `migrate` or `eject` an explicit path such as `./store`; unrecognized bare client names fail before writing. `sync` continues to accept bare Store names.

Batch migration currently runs locally. Add `--workspace PROJECT` to choose its source project or `--into EXISTING_PROJECT` to receive history and skills elsewhere. Resume with `cap migrate --resume BATCH_MANIFEST`; add `--retry-failed` to retry failed items. Use the manifest path printed in the results. Queued or pending registrations remain visible in the summary, and uncertain interrupted imports require review before another publication.

## Risk Notice & Disclaimer

- **Independent open-source project.** Agent Capsule is community-built and is not affiliated with or endorsed by OpenAI, DeepSeek, Anthropic, or Pi. Client updates may change how sessions are stored on disk.
- **Review before you share.** Transcripts, tool output, and workspace snapshots often contain private code, unpublished drafts, local paths, or credentials. Keep full `pack` snapshots for yourself. Before sending a capsule to someone else, use `distill` to pick specific teaching turns, leave private files out, run `audit-share`, and read through the kept conversation yourself. For example, when everything you want to pass along happened in turn 1:

```sh
cap pack mentor
cap distill mentor --turns 1 --workspace-mode none --public -o ../lesson.capsule
cap audit-share ../lesson.capsule
```

- **Protect uncommitted local work.** Attaching a capsule aborts on file conflicts by default so existing files aren’t overwritten. Even so, check `git status` and commit or back up uncommitted changes (including untracked files) before importing into an important repo or manuscript folder. Provided “as is” under the MIT License—see [sharing and conflict handling](docs/WORKFLOW-SHARING.md).

## Building from Source

Clone the repository and run Bun 1.4+ from its root. Prebuilt CLI and native plugin entry points ship in `lib/`, so you can type-check, run sandboxed core tests, and pack a local tarball without checking out upstream client repos:

```sh
git clone https://github.com/agentcapsule/agent-capsule.git
cd agent-capsule
bun install --frozen-lockfile
bun run check
bun run test:sandbox -- "$(command -v bun)" test "$PWD/test/core.test.ts"
npm pack --ignore-scripts
```

This writes `agent-capsule-1.1.0.tgz`. Maintainers editing the bundled host integrations can rebuild `lib/` with `bun run build` after pointing `CAPSULE_PI_RUNTIME` and `CAPSULE_DSH_RUNTIME` at clean Pi and DSH checkouts at their [pinned revisions](src/projection-sources.ts) (see the full reproducible build steps in the [release workflow](.github/workflows/release.yml)).

To point your local CLI, DSH Desktop, Pi, and chat Skills directly at this git checkout, run `bun run dev:install`. Quit DSH Desktop once before switching over from an npm-installed plugin, then reopen Desktop and run `/reload` in Pi ([local checkout setup](INSTALL.md)).

## Repository Structure

| Directory | What lives here |
| --- | --- |
| `.github/` | CI, GitHub Pages, and release workflows |
| `benchmark/` | Context-Bench tasks, migration scenarios, and capability matrix receipts |
| `docs/` | Protocol specs, validation reports, and README artwork |
| `examples/` | Account-free offline quickstart and starter workflows |
| `integrations/` | Native chat plugins for DeepSeek Harness and Pi |
| `lib/` | Prebuilt CLI, workers, context projectors, and plugin entry points |
| `scripts/` | Build, sandbox test, public-path audit, and release scripts |
| `skills/` | In-chat Capsule Skill for Codex and Claude Code |
| `src/` | Content-addressed store, session discovery, dialect translation, sharing, and recovery engine |
| `test/` | Engine, CLI, native plugin, and documentation contract tests |

## Contributing

Bug reports, new harness adapters, fixes, and doc improvements are all welcome. When opening an issue, include your OS, client version, and reproduction steps—`cap doctor` gives a quick environment summary (strip out personal paths and private chat text before pasting).

Before sending a pull request, run `bun run check` and the sandboxed tests covering your change. Any example capsules or transcripts included in a PR must use synthetic or explicitly shareable conversations and pass `cap audit-share`.

## License & Scope

The core engine, plugins, and original docs and illustrations are released under the [MIT License](LICENSE). Included Letta Context-Bench tasks and synthetic fixtures remain under their upstream Apache-2.0 license ([benchmark attribution](benchmark/NOTICE.md) · [benchmark license](benchmark/context-bench/LICENSE)).

Third-party product names belong to their respective owners and are used only to describe compatibility.

## Acknowledgments

Thanks to the DeepSeek Harness, Pi, Codex, and Claude Code teams for building the environments our agents live in every day—and to the labmates, students, and colleagues who threw their real papers, repos, and pipelines at early builds and told us every place it felt rough.
