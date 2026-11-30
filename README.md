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
  <p>Your agent goes where you go. Close your laptop, join your friends, and pick up the pipeline from its last checkpoint.</p>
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

## Installation & Quickstart

### Install by Asking Your Agent (Recommended)

Paste this prompt into **Codex**, **DeepSeek Harness**, **Pi**, or **Claude Code**:

> Install `agent-capsule` globally with `npm install -g agent-capsule`, run `cap setup --json` and `cap doctor --json` to configure Capsule across my installed harnesses (Codex, DeepSeek Harness Desktop, Pi, and Claude Code), verify `store.valid`, and tell me if an open DeepSeek Harness or Pi window needs a one-time restart.

Full non-interactive fallback rules (Node.js 22+ / Bun 1.4+ detection, user-owned `npm` prefix on `EACCES`, and `npmmirror` registry fallback) live in [INSTALL.md](INSTALL.md).

### Start in Your Chat

You can also add Capsule directly inside your harness:

1. **DSH Desktop:** open **Plugins → Add Plugin**, enter `agent-capsule`, and enable Capsule in the **desktop** profile. **Pi:** run `pi install npm:agent-capsule` and restart Pi.
2. In the receiving chat, type `/cap` to list recent completed conversations. Then type `/cap grab 1` to continue the first one. DSH adds it to the project’s sidebar. Pi switches to the imported session.
3. Type `/cap setup` once to enable the companion Skill in Codex. In a Codex chat, ask **“$cap, move this conversation and workspace to DeepSeek Harness.”** In DSH or Pi, `/cap export my-agent` writes an audited share copy to `~/Desktop/my-agent.capsule`.

### Use the CLI

With Node.js 22+ (or Bun 1.4+) and `npm`, install `cap` and `capsule` globally and register your local harnesses:

```sh
npm install -g agent-capsule
cap setup
cap doctor
```

`cap setup` installs chat skills and registers detected DSH Desktop and Pi profiles, even when their commands are outside `PATH`. Quit DSH Desktop and rerun `cap setup --dsh-desktop` if its profile is locked. Select specific integrations with `--skills`, `--dsh-desktop`, or `--pi` (pass `--json` for scripts). The optional `cap rebuild --sandbox` command requires `@anthropic-ai/sandbox-runtime` installed alongside Capsule.

From your project directory, list its sessions, including those from linked Git worktrees, then hand the most recent completed session to DSH. Open the project in DSH Desktop to find the imported conversation.

<!-- quickstart:begin -->
```sh
cap sessions
cap eject --to dsh
```
<!-- quickstart:end -->

A local grab or in-place eject continues in the original folder without copying its files. Portable packs skip untracked virtual environments and build caches. Use `cap pack --include-ephemeral` to include them or `cap pack --strict-symlinks` to stop on an external symlink. By default, the pack report lists skipped external links.

To carry a private snapshot to another machine, run `cap pack -o ../reviewer.capsule`, copy the archive, then run `cap open ../reviewer.capsule --attach . --to pi` from the receiving project, with the archive in its parent directory. To try the full flow without a model account, use the [offline walkthrough](examples/quickstart/README.md).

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
| `docs/` | Technical reports, protocol specifications, Capsule Hub, and illustrations |
| `examples/` | An offline quickstart and starter agent workflows |
| `integrations/` | Native DSH and Pi chat integrations |
| `lib/` | Prebuilt CLI, workers, projectors, and native extension entry points |
| `scripts/` | Build, sandbox, verification, and release tools |
| `skills/` | The Capsule chat Skill and its self-capture instructions |
| `src/` | Image storage, session discovery, host translation, sharing, and recovery |
| `test/` | Engine, CLI, native integration, and documentation regression tests |

## Contributing

Issues, harness adapters, bug fixes, and documentation improvements are welcome. For a bug report, include the host version, your OS, and the steps that reproduced the problem. Run `cap doctor` to check the local environment, and redact personal paths and private conversations before sharing diagnostics.

Before opening a pull request, run the type check and the sandboxed tests relevant to your change. If you have taught an agent a reusable workflow, such as paper reviewing or test-driven debugging, you can propose an audited example for Capsule Hub. [Starter agents](examples/starter-agents) · [Capsule Hub](docs/product/index.html)

## License & Scope

The core engine, plugins, and original documentation and illustrations are distributed under the [MIT License](LICENSE). Selected Letta Context-Bench questions and synthetic data retain their upstream Apache-2.0 license. [Benchmark attribution](benchmark/NOTICE.md) · [Benchmark license](benchmark/context-bench/LICENSE)

Third-party product names belong to their respective owners and identify compatible software.

## Acknowledgments

Thank you to the DeepSeek Harness, Pi, Codex, and Claude Code teams for building the tools these sessions live in, and to the colleagues and students who tested handoffs against their everyday work.
