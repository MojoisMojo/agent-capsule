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
</div>

https://github.com/user-attachments/assets/2b8cc570-a00d-4618-8376-2a2160abf24a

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

**Hit a rate limit in Claude Code?** In your project, run `cap move --to codex` to pick up the last completed conversation in Codex. Pi and DeepSeek Harness can take over too. All four hosts have passed native-tool replay in both directions. Paid continuations cover Pi, DSH and Codex as receivers. [Results by route](docs/MIGRATION-MATRIX.md)

Older Claude Code sessions can travel too. For example, the official 2.0.9 client saved the conversation and tool results without saving the API request. Capsule restored that transcript into Codex and marked it `transcript-only` in the receipt. [What the receipt certifies](docs/reports/schema-compatibility.md)

**Using Antigravity?** This source release can export a conversation from its full desktop transcript to the other four hosts. [Antigravity formats and coverage](docs/reports/antigravity-migration.md)

## Why Agent Capsule?

After `SKILL.md`, what does an agent look like when it can actually accumulate experience and keep evolving?

Anyone who has written a static Skill from scratch knows the friction—and bending someone else’s static prompt to fit your own workflow is often even harder. Think back to the best session you’ve ever had with an agent. Maybe you started with a blank chat, maybe with a rough `SKILL.md`. Over thirty or fifty turns on a real problem, you filled in missing context, pushed back on a bad assumption, showed a counterexample, and explained what a good result looks like. By the end, the agent didn’t just know your rules—it knew *why* you threw out the first design and which edge cases you care about next.

**We believe a session shaped around real work and human feedback *is* the real Agent.** Static instructions state conclusions; a lived session preserves the judgment behind them—the exact pushback that changed an approach, the counterexample that drew the boundary around a rule. Hand-written prompts and automatic summaries flatten that texture away, even though in real work it keeps growing with every task you tackle.

That is why we built **Agent Capsule**. If `SKILL.md` is a `Dockerfile`, a **`.capsule` is `docker commit` for a working session**—taken right at the moment your agent has figured out how you work, freezing conversation, tool trace, skills, and workspace together into one portable image. Move it across clients, sync it across machines, or pass it to your team: **trained by one person, ready for many, and still alive for everyone who picks it up next**. When a student attaches a mentor’s review capsule, they inherit its standards on turn one—and keep teaching it with their own drafts and feedback from turn two onward.

**Maybe `.capsule` is what a Skill looks like once it comes alive.**

## Installation

Use macOS or Linux for all workflows. Native Windows supports chat history in Codex, Claude Code and Antigravity with Node.js 22.13 or newer (24 recommended). Use WSL2 for other workflows and the Pi and DSH plugins.

### Option 1: Ask your Agent to install it (Recommended)

Paste this prompt into **DeepSeek Harness**, **Codex**, **Claude Code**, **Pi**, or **Antigravity**:

> Follow `https://raw.githubusercontent.com/agentcapsule/agent-capsule/main/INSTALL.md` to set up Agent Capsule. If it’s already installed, check for updates and ask me before upgrading. Otherwise, install it. Then tell me which clients are ready and what to try in a new chat.

Your agent checks the existing installation first. On native Windows, it uses PowerShell to configure history Skills. In DSH Desktop or Web, agents with access to the plugin manager can install the plugin in chat or update it after you confirm. If DSH requires removing the old version first, the agent asks before replacing it.

Prefer installing straight inside one client without running `npm` first?

- **DeepSeek Harness (Desktop / Web)**: Check the latest version with `npm view agent-capsule@latest version`, then enter `agent-capsule@<version>` in **Plugins → Add Plugin** (then run `/cap setup` in chat to wire up other clients, or `/cap update` later for exact upgrade steps).
- **Pi**: `pi install npm:agent-capsule` (then restart Pi or `/reload`, and run `/cap setup` if you also use other clients).
- **Claude Code**: `/plugin marketplace add agentcapsule/agent-capsule` then `/plugin install agent-capsule@agent-capsule` ([Claude plugin guide](integrations/claude/README.md)).
- **Antigravity**: Copy or load the plugin bundle at [integrations/antigravity](integrations/antigravity/README.md).

### Option 2: Install from the terminal (CLI + all clients)

On native Windows, run `npm.cmd install -g agent-capsule` followed by `cap.cmd setup --skills` in PowerShell. The commands below apply to Linux, macOS and WSL2.

With **Node.js 22+** (or **Bun 1.4+**) installed, run:

```sh
npm install -g agent-capsule && cap setup && cap doctor
```

| Where you work | Trigger & notes |
| --- | --- |
| DeepSeek Harness Desktop / Web | `/cap` — if Desktop is open, `cap setup` reports `locked`; quit Desktop once and rerun `cap setup --dsh-desktop`, or add `agent-capsule` under **Plugins → Add Plugin**. Web uses `cap setup --dsh-profile web` (requires `dsh` CLI and `pnpm`). |
| Pi | `/cap` — registered automatically by `cap setup` (restart Pi once after first install). |
| Codex | `$cap` — installed into `~/.codex/skills/{capsule,cap}` (open a new Codex chat). |
| Claude Code | `/cap` — installed into `~/.claude/` via `cap setup` or the native plugin above (open a new chat). |
| Antigravity | `/cap` — installed via `cap setup --antigravity` or the plugin bundle above (open a new chat or run `/skills reload`). |

Run `cap --version` (or `cap -v`) to check the CLI version. Global npm upgrades and linked checkout builds refresh [skills managed by that installation](INSTALL.md#refresh-skills-and-plugins) and preserve manual edits. Run `cap setup --skills` to configure Codex, Claude Code and detected Antigravity installations. Use `cap setup --antigravity` for Antigravity alone. Open a new chat to load updated skills.

Run `cap update` to upgrade the global CLI and sync enabled plugins and Skills in one step (`cap update --check` only checks). After a manual npm upgrade, run `cap setup` to update older enabled plugins while leaving disabled plugins alone. If Desktop reports `locked`, quit it fully and rerun `cap setup --dsh-desktop`. To test from a Git clone, run `bun run dev:install` ([INSTALL.md](INSTALL.md)).

## Usage Guide

**Trying Capsule with one client?** Download the four-turn [systems paper reviewer](docs/samples/systems-paper-reviewer.capsule). It carries an example review, a correction and a worksheet. From the project you want to review, run `cap load ~/Downloads/systems-paper-reviewer.capsule --attach . --to codex`. Choose `pi` or `dsh` for those clients. [Browse all three starter capsules](docs/index.html#starters)

### In DeepSeek Harness Desktop

**Pick up work you started in Codex or Pi.** Type `/cap` (or `/cap sessions`) in the DSH chat box to list your recent conversations across local tools along with their project folders. Run `/cap load 1` to pull in the top entry, or pass a folder directly with `/cap load "~/work/paper draft"` to load the latest finished session from that directory. Once the import receipt appears, expand that project in the left sidebar and click the new session—it points straight at your existing project folder, so your next edit modifies the same files on disk.

<p align="center"><img src="docs/assets/readme/en/usage-dsh-grab.webp" width="920" alt="DSH lists the recent Codex paper review and its project path, with /cap load 1 ready in the composer"></p>

**Export a workflow for a teammate.** Wait for the current turn to finish, then run `/cap save --share -t my-reviewer -o "~/Desktop/my-reviewer.capsule"`. By default, sharing keeps answered exchanges, masks home directory names, Git remotes and long hex IDs in the copy, then audits it. The CLI groups warnings and name conflicts into one decision. Chat commands show warnings in the receipt. Run `/cap audit "~/Desktop/my-reviewer.capsule"` for details. Skim the kept turns before sending the file to make sure no private context stayed in the chat. For a private backup of the filtered project, use `cap save -w all` from the CLI below.

**Attach a teammate’s capsule to your own project.** Open **your own project folder** in DSH and run `/cap load ~/Downloads/team-agent.capsule` in the chat. The imported history shows up as a new session under your project, alongside any bundled skills or instruction files. If a file would collide with something already in your folder, Capsule stops immediately instead of overwriting your work.

**Hand the current DSH session off to another tool.** Run `/cap move --to codex` or `/cap move --to pi`. Your project files stay right where they are—just switch over to the target app and open the transferred conversation from the sidebar (or with the resume command printed in the reply).

<p align="center"><img src="docs/assets/readme/en/usage-dsh-share.webp" width="920" alt="The DeepSeek Harness command input and receipt for an audited workflow export"></p>

### In Codex Desktop and CLI

Open Codex inside your project directory and mention `$cap`, `$capsule`, or Capsule in plain English. Here are the four everyday workflows:

| What you ask in Codex | What happens |
| --- | --- |
| **“$cap move this conversation and workspace to DeepSeek Harness.”** | Capsule snapshots everything up through the last finished turn, leaving your handoff message out of the history. If DSH Desktop is running with the plugin enabled, click the new session under the same project in DSH’s sidebar; if the reply says **queued**, launch DSH with the plugin enabled and it will appear automatically. |
| **“$capsule bring my latest Pi conversation for this project into Codex.”** | The Skill finds the latest finished session for this folder in Pi (or DeepSeek Harness, if you ask for DSH) and brings it in as a new Codex thread in the same project. |
| **“Use Capsule to save this conversation to my Desktop.”** | Writes a full private snapshot—conversation plus project files—to `~/Desktop/my-work.capsule` by default. If you plan to send it to someone else, ask Capsule to save with `--share` (selecting the teaching turns) and review the audit warnings first. |
| **“$cap attach ~/Desktop/team-agent.capsule to this project.”** | Attaches the capsule into your current folder and creates a fresh Codex conversation. If any bundled file conflicts with an existing local file, Capsule names the path and aborts without touching your files. |

**Where to pick up in Codex.** In Codex Desktop, open the project and click the newly imported thread in the session list (reopen the project if the sidebar hasn’t refreshed yet). In the CLI, run `codex resume SESSION_ID` from the project folder using the ID printed in the reply. Your original Codex chat stays untouched.

**When to trigger a handoff.** Finish at least one real turn of work first. Reading the Skill, listing sessions, or fixing a typo in a Capsule command can all happen inside the handoff turn itself—but if the agent also edited project files during the current turn, let it finish replying and send the handoff request as a separate message so those edits and their explanation travel together.

<p align="center"><img src="docs/assets/readme/en/usage-codex.webp" width="920" alt="A Codex CLI handoff request beside the imported paper review in the DSH workspace sidebar"></p>

### In Pi

Once the extension is installed, type `/cap` in Pi to browse recent sessions by number, title, and folder, then run `/cap load 1` to switch straight into the imported conversation with tools bound to that project. If you dismiss the immediate switch prompt, you can open the session anytime via Pi’s `/resume`.

Run `/cap save -t my-reviewer` then `/cap export my-reviewer` to write a share-audited capsule to `~/Desktop/my-reviewer.capsule`, or `/cap load ~/Downloads/team-agent.capsule` to attach a teammate’s capsule to the project you currently have open.

### From Antigravity Desktop or CLI

Use this repository build and run `cap setup --antigravity` once. In a new Antigravity chat, type `/cap` and ask it to find a completed conversation from your project. Select the title you recognize, then ask to save it to your Desktop or continue it in DeepSeek Harness. Capsule reads the full transcript that Antigravity wrote locally. To hand off the current chat, ask “Move this chat to DSH.” The Skill uses the most recent completed turn. Google’s CLI 1.5.20 handed a chat to Pi using its own workspace index. The local SDK was tested separately with a fixture index. The session list explains when the available records are incomplete.

To use a shared workflow **inside** Antigravity, run `cap load team.capsule --to antigravity --attach .` in your project. Open a new chat there to use its project skills, rules and a bounded excerpt of up to six recent messages. The original sidebar history stays in its source client. The [adapter report](docs/reports/antigravity-migration.md) records the file formats and the checks run so far.

### A year-end letter from your chats

Send the [installation prompt](#installation) and follow any reload instructions. Once Capsule is ready, send the message below as written. If Capsule is already installed, start here. The agent will ask which machines to include if your history needs a refresh.

<details>
<summary>Show the full “We’ve known each other for a long time” prompt</summary>

> We’ve known each other for a long time. This year you’ve seen many sides of me.
> As the year draws to a close, what would you like to say to me?
> Maybe you’ve noticed something I haven’t seen in myself. Maybe there’s something you’d like to remind me of, push back on, affirm, or finally tell me.
> You don’t have to flatter me, reassure me for the sake of it, or follow a particular structure. Use cap to look beyond our most recent chats and think about who you’ve come to know over the whole year.
> What you write, how you write it and how long it is are up to you.
> I’d like to read a letter that’s truly for me, a letter from 2026.

</details>

### CLI quick reference

Run these two commands inside any project folder to list recent main sessions at the workspace and linked Git worktree roots, and hand the latest finished one off to DSH:

<!-- quickstart:begin -->
```sh
cap sessions
cap move --to dsh
```
<!-- quickstart:end -->

For Codex, Claude Code, DeepSeek Harness, Pi and Antigravity, `cap sessions` matches only the resolved workspace and its linked worktree roots by default. It does not search subdirectories. Use `cap sessions --dir ./subproject` to select a subdirectory explicitly, or `cap sessions --all` to search across projects.

If the project was deleted, pass its recorded path to `cap sessions --dir ./old-project` or find it with `cap sessions --all`. Capsule searches client session stores and indexes. It excludes archived conversations and checks up to 500 recent candidates per search scope. Save the displayed number with `cap save 1` for the first row.

**Collect conversation history across projects.** Run `cap recall` in an interactive terminal to search and select SSH hosts to include alongside this computer. With no hosts selected, with `--json` or without an interactive prompt, the default is just the five clients’ non-archived chats on this computer. Use `cap recall --list-hosts` to list aliases without connecting, `cap recall --local` to skip the picker, `cap recall --host laptop --host devbox` to add two hosts or `cap recall --all-hosts` to add every listed host. Remote collection needs non-interactive SSH access and a trusted host key. Selected hosts automatically install missing runtimes and install or upgrade Capsule to the local version if needed. Newer versions stay in place.

Visible user and assistant text is stored as private **plaintext JSONL** on the machine running the command, normally under `~/.capsule/history/`. This scan has no 500-session limit and creates no images. Check `manifest.json` for the current results and any gaps. Older files can remain when a host is offline. Use `--json` for a receipt without message text.

**Find a past conversation.** Try `cap recall --local` once, then `cap history` to browse or `cap history "cache" --role user` to search your messages. Open a result with `cap history --session SESSION_ID`. Filter by project, client, SSH alias or UTC date range with `--project`, `--harness`, `--source`, `--since` and `--until` (exclusive). Results link to the original JSONL line. The private SQLite index works offline. It retains earlier results for unselected or unavailable hosts and marks them as such. Delegated chats are hidden by default.

In Codex, Claude Code, Antigravity, Pi or DSH, ask “Use cap to collect chats from this computer” or “Use cap to find our earlier discussion about caching.” The Pi and DSH plugins include the CLI and also accept `/cap recall --local` and `/cap history "cache"`. No sessions are added to your sidebar.

**Lots of machines?** Ask the agent to list SSH hosts and reply “2,5,9-12” or “All except 3 and 8”. Both include this computer. Reply “0” for this computer alone. Run `cap history --status` to check the last local collection without reading message text.

**Package and look back locally.** Use `cap recall export --index` in a terminal or `cap recall export` for a file only.

**No SSH between computers?** Ask Capsule to package this machine’s chats, or run `cap recall export`. Transfer the resulting `.hcapsule` file privately. On the other computer, ask Capsule to import that file or run `cap recall import chats.hcapsule` with its actual name. The file contains only local conversations and is **compressed and unencrypted**. Duplicates are skipped and conflicts keep existing versions. Repeat with `--on-conflict keep-both` to save changed versions separately. In Pi or DSH chats, use `/cap` in place of `cap`.

**Web chats.** Extract [your ChatGPT export](https://help.openai.com/en/articles/7260999-how-do-i-export-my-chatgpt-history-and-data) and run `cap recall import conversations.json` or supply the folder of numbered files. Only the selected branch is read. Archived chats are skipped. In [Google Takeout](https://support.google.com/gemini/answer/16920332?hl=en), select My Activity → Gemini Apps and JSON. Run `cap recall import MyActivity.json` with the extracted file. Gemini support covers recognized prompts only, marked `prompt-only`, without inferring replies or conversation boundaries. Browse with `cap history --harness chatgpt` or `cap history --harness gemini`. Both imports read only supplied files.

| List label | What gets saved |
| --- | --- |
| `project missing` | Session history without project files, skills or Git history. The directory stays deleted. |
| `last completed turn` | The last complete reply and earlier history while the next turn runs. Workspace files reflect save time. |
| `unanswered question` | The submitted question on a first unfinished turn or after a confirmed stop, plus any verified earlier turns. Partial replies and tools from the unfinished turn are omitted. |
| `Q&A only` | Antigravity text exchanges recovered without tools, attachments or the full native transcript. |

A title or queued draft alone cannot establish a submitted question. The list shows a reason when a conversation is `skipped`.

Run `cap save -i` to search sessions, select several with Space, choose workspace files and review the estimated size and redactions. Ctrl+C cancels. `NO_COLOR=1` keeps the interactive prompts and disables color. Scripts can use `--json` for the full receipt.

In both `cap save` and `/cap save`, the optional positional argument selects sessions by list number, range or ID. Use `-t` or `--tag` to name the image (`--ref` also works). For example, `/cap save 1` saves the first listed session and `/cap save 1 -t picked -w all` includes the full filtered workspace. Without a tag, Capsule generates a name from the project and time, even when you specify an archive with `-o`.

`cap save` prints the saved path. At a Git project root it defaults to `-w git`. Elsewhere it uses `-w used`, which includes files referenced by tool calls (project instructions and skills are selected independently with `-s`, defaulting to `local`). Git mode saves a delta with local commits, staged and unstaged changes, and filtered untracked files. Restore into a clean clone on the saved branch at the base commit with `cap load review pi -d ./review-clone`. For a new directory Capsule tries to fetch the base from a saved origin URL with credentials removed. If the base is unavailable, clone or fetch first. Use `-w all` for a self-contained offline backup. See [workspace selection and Git privacy](docs/WORKSPACE-POLICY.md#choosing-what-to-save).

| Goal | Command |
| --- | --- |
| List Codex sessions across all projects | `cap sessions -a codex` |
| Collect this machine’s conversation history | `cap recall --local` |
| Hand row 1 to Pi on this machine, keeping the project in place | `cap mv 1 pi` |
| Save rows 1–3 from the last list for one workspace | `cap save -n 3 -t review` |
| Save the two most recently completed sessions, including a file and excluding a directory | `cap save -rn 2 -t notes -w used -I outline.md -X drafts` |
| Save selected rows with one shared workspace and export the collection | `cap save 1,3 -t review -o review.capsule` |
| Choose which collection members to restore into a new directory | `cap load review.capsule pi -i -d ./review-copy` |
| Save a full private snapshot before switching machines | `cap save -t paper -w all -o ../paper.capsule` |
| Attach a copied snapshot to the current project and open in Pi | `cap load ../paper.capsule pi --attach .` |
| Register the default library on the SSH host named by `SSH_HOST` | `cap remote add backup "ssh://$SSH_HOST"` |
| Send missing chunks to that library or fetch them back | `cap push paper backup` or `cap pull paper backup` |
| Open the synced image on the receiving machine | `cap load paper pi -d ./paper-copy` |
| Distill just turn 1 for sharing, without any workspace files | `cap save --from paper --share --turns 1 -o ../lesson.capsule` |
| Scan a `.capsule` archive for secrets or private paths before sending | `cap audit ../lesson.capsule` |
| Check harness integrations and local store health | `cap doctor --json` |

A range such as `cap save 1-3 -t review` also uses the last list. `cap load review` restores all members, preferring each original harness when installed and available to receive. `cap export review` writes `./review.capsule`. `cap import review.capsule` adds a suffix like `-2` if the name is taken. Use `-f` to replace the existing archive or name.

`cap push paper --to backup` can send the first image to an empty SSH host. `cap pull paper --from backup` fetches an existing image. If the remote host only has a session, save it there first with `cap save -t paper`.

**Automatic SSH setup.** Once you choose a host for `recall`, `push` or `pull`, setup proceeds without a second prompt, including in scripts and `--json` mode. If the remote CLI is missing or older, Capsule installs the exact local version and runs `cap setup --json` for detected clients. Equal or newer versions are reused as they are.

Capsule uses Node.js 22+ with npm or Bun 1.4+ to install from the npm registry. If neither is available, it downloads and verifies a private runtime on supported Linux and macOS hosts, trying Node.js first and then Bun.

A private install adds `cap` and `capsule` to your login `PATH` without changing the system runtime. Log in again or run `~/.local/share/agent-capsule/ssh/commands/cap` directly. See [SSH installation and recovery](docs/REGISTRY-PROTOCOL-V1.md#serverless-ssh-transport).

A pathless SSH URL selects the library shown by the remote user's `cap images`. An explicit URL path selects a different library. Targets can also be an SSH Host entry or an explicit local directory like `./shared`. Use `cap remote ls` to check global aliases and `cap remote rm backup` to remove one. See the [offline walkthrough](examples/quickstart/README.md).

## Risk Notice & Disclaimer

- **Independent open-source project.** Agent Capsule is community-built and is not affiliated with or endorsed by OpenAI, DeepSeek, Anthropic, or Pi. Client updates may change how sessions are stored on disk.
- **Review before you share.** Transcripts, tool output, and workspace snapshots often contain private code, unpublished drafts, local paths, or credentials. Keep full private snapshots for yourself. Before sending a capsule to someone else, use `save --share` to pick specific teaching turns, leave private files out, run `audit`, and read through the kept conversation yourself. For example, when everything you want to pass along happened in turn 1:

```sh
cap save -t mentor
cap save --from mentor --share --turns 1 -o ../lesson.capsule
cap audit ../lesson.capsule
```

- **Protect uncommitted local work.** Attaching a capsule aborts on file conflicts by default so existing files aren’t overwritten. Even so, check `git status` and commit or back up uncommitted changes (including untracked files) before importing into an important repo or manuscript folder. Provided “as is” under the MIT License—see [sharing and conflict handling](docs/WORKFLOW-SHARING.md).

## Building from Source

Clone the repository and run Bun 1.4+ from its root. `lib/` is generated and no longer tracked, so a clean checkout builds it from the pinned Pi and DSH sources:

```sh
git clone https://github.com/agentcapsule/agent-capsule.git
cd agent-capsule
bun install --frozen-lockfile
bun run build          # prepares .cache/runtimes/ and writes lib/
bun run check
bun run test:sandbox -- "$(command -v bun)" test "$PWD/test/core.test.ts"
npm pack --ignore-scripts
```

This writes `agent-capsule-1.3.0.tgz` with the generated CLI, worker, and plugin entries under `lib/`. `bun run build` uses the revisions in [runtime-pins.json](runtime-pins.json); set `CAPSULE_PI_RUNTIME` and `CAPSULE_DSH_RUNTIME` to reuse explicit clean checkouts. For CLI-only iteration, `bun run build:cli` rebuilds just the CLI entry points (see the full reproducible steps in the [release workflow](.github/workflows/release.yml)).

To point your local CLI, DSH Desktop, Pi, and chat Skills directly at this git checkout, run `bun run dev:install`. Quit DSH Desktop once before switching over from an npm-installed plugin, then reopen Desktop and run `/reload` in Pi ([local checkout setup](INSTALL.md)).

## Repository Structure

| Directory | What lives here |
| --- | --- |
| `.github/` | CI, GitHub Pages, and release workflows |
| `benchmark/` | Context-Bench tasks, migration scenarios, and capability matrix receipts |
| `docs/` | Protocol specs, validation reports, and README artwork |
| `examples/` | Account-free offline quickstart and starter workflows |
| `integrations/` | Native chat plugins for DeepSeek Harness and Pi, plus Claude Code and Antigravity plugin bundles |
| `lib/` | Generated CLI, workers, context projectors, and plugin entry points (Git-ignored; included in npm packages) |
| `scripts/` | Build, sandbox test, public-path audit, and release scripts |
| `skills/` | In-chat Capsule Skills for Codex, Claude Code, and Antigravity |
| `src/` | Content-addressed store, session discovery, dialect translation, sharing, and recovery engine |
| `test/` | Engine, CLI, native plugin, and documentation contract tests |

## Contributing

Bug reports, new harness adapters, fixes, and doc improvements are all welcome. When opening an issue, include your OS, client version, and reproduction steps—`cap doctor --report` prints an environment summary and recent logs (home paths are folded to `~` and recognized secrets and chat text are filtered; review the output before pasting).

Before sending a pull request, run `bun run check` and the sandboxed tests covering your change. Any example capsules or transcripts included in a PR must use synthetic or explicitly shareable conversations and pass `cap audit <file>`.

## License & Scope

The core engine, plugins, and original docs and illustrations are released under the [MIT License](LICENSE). Included Letta Context-Bench tasks and synthetic fixtures remain under their upstream Apache-2.0 license ([benchmark attribution](benchmark/NOTICE.md) · [benchmark license](benchmark/context-bench/LICENSE)).

Third-party product names belong to their respective owners and are used only to describe compatibility.

## Acknowledgments

Thanks to the DeepSeek Harness, Pi, Codex, and Claude Code teams for building the environments our agents live in every day—and to the labmates, students, and colleagues who threw their real papers, repos, and pipelines at early builds and told us every place it felt rough.

<p align="center">
  Scan with WeChat to join the Agent Capsule user group.<br>
  <img src="docs/assets/readme/wechat-group.png" width="240" alt="QR code for the Agent Capsule WeChat group">
</p>
