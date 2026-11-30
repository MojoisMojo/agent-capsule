<div align="center">
  <p><a href="README.zh-CN.md">简体中文</a> · English</p>
  <img src="docs/assets/logo-mark.svg" width="64" height="64" alt="Agent Capsule">
  <h1>Let Your Agent Flow Freely Across Any Harness!</h1>
  <p>Carry your conversation and half-finished work across DeepSeek Harness, Codex, Pi, and devices.</p>
  <p>
    <a href="https://www.npmjs.com/package/agent-capsule"><img src="docs/assets/readme/package.svg" alt="agent-capsule package"></a>
    <a href="LICENSE"><img src="docs/assets/readme/license.svg" alt="MIT license"></a>
    <a href="docs/MIGRATION-MATRIX.md"><img src="docs/assets/readme/harnesses.svg" alt="Supported harnesses: Codex, DSH and Pi"></a>
  </p>
  <img src="docs/assets/readme/en/hero-v3.webp" width="920" alt="The same dataset conversation open across desktop tools and a mobile client">
</div>

<br>

<div align="center">
  <h2>With Capsule, You’re Never Tied to One Machine</h2>
  <p>Take your agent with you. Close your laptop, join your friends, and pick up the pipeline from its last checkpoint.</p>
  <img src="docs/assets/readme/en/scene-1-mobility.webp" width="920" alt="Yao leaves for barbecue as her dataset pipeline resumes on the server and she checks it from her phone">
</div>

<br>

<div align="center">
  <h2>Escape a Stubborn Model</h2>
  <p>When a model gets stuck, take the conversation and everything you’ve taught it to a harness that works better for you.</p>
  <img src="docs/assets/readme/en/scene-2-escape.webp" width="920" alt="Yao helps Du move a systems-security discussion from Codex to DeepSeek Harness, where it picks up at his last question">
</div>

<br>

<div align="center">
  <h2>Pass On Your Craft!</h2>
  <p>“Could I borrow your agent?” Give a teammate a Skill that grows with every correction, example, and conversation.</p>
  <img src="docs/assets/readme/en/scene-3-mentor.webp" width="920" alt="Du shares his original pipeline skill and the conversations that refined it with Zou">
</div>

---

## What is Agent Capsule?

Agent Capsule packages a working session and its project state into a portable image, a **`.capsule`**. It captures the saved conversation, tool history, selected workspace files, and skills behind the next turn.

- **Continue on another machine.** Pack the session on your laptop and open it on a workstation or server. A pipeline with saved checkpoints can resume there, and you can follow the work from a mobile client.
- **Switch harnesses mid-task.** When you hit a rate limit or want another model’s take, carry over the conversation, uncommitted edits, and decisions you’ve already made. The migration itself uses **zero model tokens**.
- **Share an agent like a file.** Send a teammate or student the turns and skills that taught your agent how you work. They can attach the capsule to their own project and build on it.

**Current support.** The primary harnesses are **Codex, DeepSeek Harness (DSH), and Pi**. Full **Claude Code** support *(previewed in the hero illustration above)* is coming soon. The capability matrix records the versions and routes tested. [Capability matrix](docs/MIGRATION-MATRIX.md)

## Why Agent Capsule?

After `SKILL.md`, what form should an agent take if it is going to accumulate experience and keep evolving?

Writing a good static Skill from scratch is hard. Adapting someone else’s Skill to your own work can be harder. Think about how you actually teach an agent. You open a session, perhaps with an existing Skill, and give it a real task. You supply missing context, correct a bad assumption, show it what a good result looks like, and try again. Fifty turns later, it knows why you rejected the first design and which details you care about in the next one.

**We believe that a session inside a harness, shaped over time around a specific task through conversation and human feedback, is the real Agent.** Like a Skill, that session embodies your judgment, constraints, and taste. Its history also holds the examples and corrections that give a rule its meaning. Those are difficult to capture in a hand-written instruction or an automatic summary. They keep changing as the work progresses.

If `SKILL.md` is a `Dockerfile`, then a **`.capsule` is the session’s container image**. Think of `docker commit` at the moment the agent has learned how you work. Its conversation, tools, skills, and workspace can now travel together. The same agent can move across harnesses, be distributed across devices, and be cultivated by one person for many others to use. Each recipient can keep talking to it, correct it, and take it in a new direction.

**Perhaps Agent Capsule is what a Skill was meant to become.**

## Installation

### Install by Asking Your Agent (Recommended)

Paste this prompt into **Codex**, **DeepSeek Harness**, **Pi**, or **Claude Code**:

> Install `agent-capsule` globally with `npm install -g agent-capsule`, run `cap setup --json` and `cap doctor --json` to configure Capsule across my installed harnesses (Codex, DeepSeek Harness Desktop, Pi, and Claude Code), verify `store.valid`, and tell me if an open DeepSeek Harness or Pi window needs a one-time restart.

Full non-interactive fallback rules (Node.js 22+ / Bun 1.4+ detection, user-owned `npm` prefix on `EACCES`, and `npmmirror` registry fallback) live in [INSTALL.md](INSTALL.md).

The usage guide below was verified against this checkout. For the updated Codex Skill and desktop resume fixes, run `bun run dev:install` from this repository until the next npm release. [Local installation](INSTALL.md)

### Install in a specific app

| Where you work | How to enable Capsule |
| --- | --- |
| DeepSeek Harness Desktop | Open **Plugins → Add Plugin**, enter `agent-capsule`, and enable it in the **desktop** profile. |
| Pi | Run `pi install npm:agent-capsule`, then restart Pi. |
| Codex | Run `/cap setup` in DSH or Pi, or run `cap setup --skills` after installing the CLI. Start a new Codex chat to use the Skill. |
| Terminal | With Node.js 22+ and npm, run `npm install -g agent-capsule`, then `cap setup` and `cap doctor`. |

Setup detects local profiles even when their commands are outside your shell’s PATH. If DSH reports a locked desktop profile, quit the app, run `cap setup --dsh-desktop`, then reopen it.

## Usage Guide

### In DeepSeek Harness Desktop

**Pick up a project you started in Codex or Pi.** Type `/cap` (or `/cap recent`) in the DSH chat. Find the title and project path you recognize, then enter `/cap grab 1` for the first result. If you know the folder, use `/cap grab "~/work/paper draft"` to pick its most recent completed conversation from another harness. When the import receipt appears, expand that project in the left sidebar and select the new session. The running app updates immediately. Your next edit uses the original files on disk.

<p align="center"><img src="docs/assets/readme/en/usage-dsh-grab.webp" width="920" alt="DSH lists the recent Codex paper review and its project path, with /cap grab 1 ready in the composer"></p>

**Save a workflow for a teammate.** Finish the current turn and enter `/cap export my-reviewer`. Capsule keeps the selected conversation and its workspace skeleton, runs the share audit, and writes `~/Desktop/my-reviewer.capsule` after it passes. Read the retained conversation for private material before sending it. For a private snapshot that also carries your project files, use the CLI pack command below.

**Use a capsule someone sent you.** Open *your receiving project* in DSH. From its chat run `/cap grab ~/Downloads/team-agent.capsule`. The history becomes a new session in this project and template files are attached here. A file conflict stops the attachment so you can inspect the files before trying again.

**Continue this DSH session in another tool.** Enter `/cap eject --to codex` or `/cap eject --to pi`. Keep working in the same project directory. Follow the reply to open the newly registered session in the receiving app.

<p align="center"><img src="docs/assets/readme/en/usage-dsh-share.webp" width="920" alt="The DeepSeek Harness command input and receipt for an audited workflow export"></p>

### In Codex Desktop and CLI with the Capsule Skill

Start in the project you want to work on. Type `$cap` or `$capsule`, or name Capsule in your request. These four requests do different things:

| Ask in Codex | What happens next |
| --- | --- |
| **“$cap move this conversation and workspace to DeepSeek Harness.”** | Capsule captures through the last completed work turn. The request you just typed is left out. With DSH Desktop and its plugin running, select the imported session under the same project in DSH. If the reply says **queued**, open DSH with the plugin enabled. |
| **“$capsule bring my latest Pi conversation for this project into Codex.”** | The Skill finds the session in the app you named. You can say **DeepSeek Harness** instead. Codex gets a new conversation in that project, with the source history. |
| **“Use Capsule to save this conversation to my Desktop.”** | You get a private snapshot, including the selected workspace files. The Skill reports the file path, normally `~/Desktop/my-work.capsule`. For an archive to send someone else, select the teaching turns and audit the export. |
| **“$cap attach ~/Desktop/team-agent.capsule to this project.”** | The current directory is the receiver. Capsule adds the archived session as a separate Codex conversation. If a file conflicts, it reports the path and stops before replacing it. |

**Where to continue.** For an import, stay in the same project and select the new conversation from its session list. If Desktop is still showing the old list, reopen the project. In the CLI, run `codex resume SESSION_ID` from that project, using the new ID in the reply. Your original Codex chat remains open.

**When to ask.** Finish at least one work turn, then ask Capsule to hand off the chat. Reading the Skill, checking sessions, or correcting a mistyped Capsule command can all happen within the handoff turn. If the agent also edited project files in that turn, let it finish and ask again in a new message so the edits and their explanation travel together.

<p align="center"><img src="docs/assets/readme/en/usage-codex.webp" width="920" alt="A Codex CLI handoff request beside the imported paper review in the DSH workspace sidebar"></p>

### In Pi

After installing the extension, enter `/cap` in Pi. Check the numbered title and path, then type `/cap grab 1`. Pi switches to the imported session and its tools use that project. If you cancel the switch, the session is available through Pi’s `/resume`.

To share the current session, enter `/cap export my-reviewer` and pick up the audited file at `~/Desktop/my-reviewer.capsule`. To bring a teammate’s archive into the project you already have open, enter `/cap grab ~/Downloads/team-agent.capsule`.

### CLI quick reference

Run these two commands from the project directory to list its sessions (including linked Git worktrees) and hand the most recent completed one to DSH:

<!-- quickstart:begin -->
```sh
cap sessions
cap eject --to dsh
```
<!-- quickstart:end -->

| What you want to do | Command |
| --- | --- |
| Save a private snapshot before moving machines | `cap pack paper -o ../paper.capsule` |
| Open that file in an existing project after copying it to the project’s parent directory | `cap open ../paper.capsule --attach . --to pi` |
| Send the saved `paper` snapshot over SSH, transferring only missing objects | `cap sync paper --to ssh://workstation/srv/capsules --ref paper` |
| Open the synced snapshot on the workstation from the receiving project | `cap open paper --store /srv/capsules --attach . --to pi` |
| Share only the first teaching turn, with no workspace files | `cap distill paper --turns 1 --workspace-mode none --public -o ../lesson.capsule` |
| Scan the resulting archive before sending it | `cap audit-share ../lesson.capsule` |
| Check host integrations and store health | `cap doctor --json` |

For SSH, install Capsule on both machines and replace `workstation` and `/srv/capsules` with your SSH host and a writable absolute store path. Local handoffs reuse the original project. Portable packs include selected files and skip untracked virtual environments and build caches by default. [Offline walkthrough](examples/quickstart/README.md) · [Workspace policy](docs/WORKSPACE-POLICY.md)

## Risk Notice & Disclaimer

- **Independent project.** Agent Capsule is a community project independent of OpenAI, DeepSeek, Anthropic, and Pi. Those teams do not endorse it. A host update can change its on-disk session format.
- **Check what you share.** Conversation turns, tool output, and workspace snapshots can include private drafts, source code, paths, or credentials. Keep the full capsule private. To share a lesson, select the teaching turns with `distill`, omit private files, and review the resulting archive and audit report. For example, if the first turn contains the lesson you intend to share:

```sh
cap pack mentor
cap distill mentor --turns 1 --workspace-mode none --public -o ../lesson.capsule
cap audit-share ../lesson.capsule
```

- **Protect the receiving workspace.** Attaching a capsule stops on file conflicts by default. Before importing into an important repository, check `git status` and commit or back up your work, including untracked files. The software is provided “as is” under the MIT license. [Sharing and conflict handling](docs/WORKFLOW-SHARING.md)

## Building from Source

From the root of a checkout, use Bun 1.4 or later. The repository ships its compiled CLI and native plugin entry points. To type-check the project, run core tests inside the OS sandbox, and build a local installable archive:

```sh
bun install --frozen-lockfile
bun run check
bun run test:sandbox -- "$(command -v bun)" test "$PWD/test/core.test.ts"
npm pack --ignore-scripts
```

This produces `agent-capsule-1.0.1.tgz` without a host source checkout. Maintainers who change the bundled host integrations also rebuild `lib/` with `bun run build`. Set `CAPSULE_PI_RUNTIME` and `CAPSULE_DSH_RUNTIME` to clean Pi and DSH source checkouts at the pinned revisions. The release workflow shows the checkout, sandboxed build, and byte comparison. [Pinned revisions](src/projection-sources.ts) · [Release workflow](.github/workflows/release.yml)

To try this checkout in your installed hosts, run `bun run dev:install` from the repository. Quit DSH Desktop before replacing an npm-installed plugin for the first time. Reopen Desktop and use `/reload` in Pi to pick up the new code. [Local installation](INSTALL.md)

## Repository Structure

| Directory | Contents |
| --- | --- |
| `.github/` | Continuous integration, Pages, and release workflows |
| `benchmark/` | Context-Bench tasks, migration scenarios, and capability evidence |
| `docs/` | Technical reports, protocol specifications, and README illustrations |
| `examples/` | An offline quickstart and starter agent workflows |
| `integrations/` | Native DSH and Pi chat integrations |
| `lib/` | Prebuilt CLI, workers, projectors, and native extension entry points |
| `scripts/` | Build, sandbox, verification, and release tools |
| `skills/` | The Capsule chat Skill and its self-capture instructions |
| `src/` | Image storage, session discovery, host translation, sharing, and recovery |
| `test/` | Engine, CLI, native integration, and documentation regression tests |

## Contributing

Issues, harness adapters, bug fixes, and documentation improvements are welcome. For a bug report, include the host version, your OS, and the steps that reproduced the problem. Run `cap doctor` to check the local environment, and redact personal paths and private conversations before sharing diagnostics.

Before opening a pull request, run the type check and the sandboxed tests relevant to your change. Examples contributed with a pull request should use synthetic or explicitly shareable conversations and pass the share audit.

## License & Scope

The core engine, plugins, and original documentation and illustrations are distributed under the [MIT License](LICENSE). Selected Letta Context-Bench questions and synthetic data retain their upstream Apache-2.0 license. [Benchmark attribution](benchmark/NOTICE.md) · [Benchmark license](benchmark/context-bench/LICENSE)

Third-party product names belong to their respective owners and identify compatible software.

## Acknowledgments

Thank you to the DeepSeek Harness, Pi, Codex, and Claude Code teams for building the tools these sessions live in, and to the colleagues and students who tested handoffs against their everyday work.
