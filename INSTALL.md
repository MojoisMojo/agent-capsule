# Agent-Driven Installation Guide (`agent-capsule`)

Read this guide when a user asks you to install or configure **Agent Capsule**. Follow the route that matches the client you are running in.

Install in macOS or Linux. On Windows use a WSL2 Linux terminal, with Capsule and the target CLI installed in that distribution. Native Windows Desktop session pools are outside this installation.

## Route by Host

- **Running in DeepSeek Harness (Desktop or Web)?**
  1. Call the built-in `plugin_manager` tool with `action: "install_bundle"`, `target: "agent-capsule"`, and `enabled: true` without running shell commands (this avoids repeated **Workspace Write** prompts).
  2. Once enabled, wait a few seconds and tell the user `/cap` is ready in this app—and if they also use Codex, Claude Code, or Antigravity on this machine, tell them to run `/cap setup` inside DSH (or install the CLI globally via the steps below) to wire up all companion clients.
  3. Stop here unless the user explicitly asks you to install the global CLI too.

- **Running in Codex, Claude Code, Pi, Antigravity, or a terminal?**
  Follow **Steps 1–5** below to install the CLI (if needed), wire up every detected client, verify health, and complete the first-run handshake.

  *(Native plugin shortcuts also work without a pre-installed CLI: `pi install npm:agent-capsule` in Pi, `/plugin marketplace add agentcapsule/agent-capsule` + `/plugin install agent-capsule@agent-capsule` in Claude Code, copying `integrations/antigravity/` into `~/.gemini/config/plugins/agent-capsule` for Antigravity, or copying `skills/{codex,claude,antigravity}/SKILL.md`—each Skill knows how to bootstrap `agent-capsule` if `cap` is missing.)*

## 1. Ground Rules for Agents

- Pass `--json` to Capsule setup and health commands and `--no-fund --no-audit` to `npm`.
- Never invoke `sudo` or interactive TTY prompts.
- Never read, edit, move, or delete user transcripts under `~/.codex`, `~/.dsh`, `~/.pi`, `~/.claude`, or `~/.gemini`.
- Never remove `~/.dsh/profiles/desktop/lock` when `cap setup` reports `"status": "locked"`—DeepSeek Harness Desktop manages its own profile lock.

## 2. Check Runtime & `npm` Prefix

Capsule runs on **Node.js >= 22** or **Bun >= 1.4**.

```sh
node -v
npm config get prefix
```

- If Node.js is missing or older than v22, check `~/.nvm/versions/node`, `~/.fnm/node-versions`, `~/.volta/bin`, Homebrew or `bun -v` (`>= 1.4`). Add the runtime’s `bin` directory to `PATH` before setup. If neither runtime is installed, stop and ask the user to install Node.js 22+.
- If the global `npm` prefix isn’t writable (`EACCES`), use a user-owned prefix.

```sh
mkdir -p "$HOME/.local"
NPM_CONFIG_PREFIX="$HOME/.local" npm install -g agent-capsule --no-fund --no-audit
export PATH="$HOME/.local/bin:$PATH"
```

## 3. Install & Wire Up Installed Clients

1. Install `agent-capsule` from npm:

```sh
npm install -g agent-capsule --no-fund --no-audit
```

If `registry.npmjs.org` times out or is unreachable on the current network, retry once via `npmmirror`:

```sh
npm install -g agent-capsule --registry=https://registry.npmmirror.com --no-fund --no-audit
```

2. Configure companion chat skills and detected client profiles in one pass:

```sh
cap setup --json
```

`cap setup --json` configures detected clients and respects disabled extensions.
- Writes a self-contained launcher at `~/.capsule/bin/cap` when installing skills.
- Installs in-chat skills for **Codex** (`~/.codex/skills/{capsule,cap}/SKILL.md`, triggered with `$cap`) and **Claude Code** (`~/.claude/skills/capsule/SKILL.md` and `~/.claude/commands/cap.md`, triggered with `/cap`).
- Installs `agent-capsule` in **DSH Desktop** through its bundled CLI. Open Desktop once and quit it fully before setup. If the CLI is missing or Desktop is open, use **Plugins → Add Plugin** in Desktop.
- Configures **DSH Web** independently using the npm `dsh` CLI and `pnpm`. A running Web instance loads the plugin within seconds.
- Registers `agent-capsule` in **Pi** (`~/.pi/agent/settings.json`) whenever Pi is present on disk—even if `pi` isn’t on `PATH`.
- Installs `~/.gemini/config/skills/cap/SKILL.md` when **Antigravity** is detected (shared by Desktop and CLI; start a new chat or run `/skills reload` to pick up `/cap`).

**If a profile reports `"status": "locked"`:**
- `dshDesktop.status === "locked"` means DeepSeek Harness Desktop is open or installing a plugin. Leave it alone and let the user know they can either quit DSH Desktop once and run `cap setup --dsh-desktop`, or add `agent-capsule` directly via **Plugins → Add Plugin** inside DSH Desktop.
- `pi.status === "locked"` means Pi’s settings file is busy; wait a second and rerun `cap setup --pi --json`.
- Need to configure just one surface? Pass `--skills`, `--dsh-desktop`, `--dsh-profile web`, `--pi`, or `--antigravity`. Only install `@anthropic-ai/sandbox-runtime` if the user explicitly asks to run `cap rebuild --sandbox`.

## 4. Verify with `cap doctor --json`

```sh
cap doctor --json
```

Check that the JSON output shows:
- `store.valid: true`
- `integrations.launcherPath` and the relevant `integrations.codexSkill` or `integrations.claudeSkill` set to `true` for configured skills
- `integrations.dshDesktopPlugin` and `integrations.dshWebPlugin` set to `true` for the profiles where Capsule is enabled
- `integrations.piExtension: true` (when the Pi extension is enabled)
- `integrations.antigravitySkill: true` (when Antigravity was configured)

## 5. First-Run Handshake (Report Back)

Give the user a concise 4-point summary so they know exactly how to start:
1. **CLI & Store:** Confirm `agent-capsule` (`cap` / `capsule`) is installed and `store.valid` passed. If you fell back to `NPM_CONFIG_PREFIX="$HOME/.local"`, show the `export PATH="$HOME/.local/bin:$PATH"` line for their shell profile (in-chat skills already point directly to `~/.capsule/bin/cap`).
2. **Connected Clients:** List each configured client and its trigger (`$cap` in Codex, `/cap` in DeepSeek Harness, Pi, Claude Code, and Antigravity), plus any skipped or `"locked"` items and how to finish them.
3. **Reload / New Chat:** Remind the user that **Codex, Claude Code, and Antigravity require opening a new chat** for newly installed Skills to appear, while **DSH Desktop and Pi** require a one-time restart (or `/reload` in Pi) when `restartRequired` is `true`.
4. **First Prompt to Try:** Give one ready-to-paste starter prompt for their current client—for example `"$cap list my sessions in this project"` (Codex) or `"/cap sessions"` (DSH / Pi / Claude Code / Antigravity).

## Refresh skills and plugins

Run `cap --version`, `cap -v`, or `cap version` to print the local CLI version. Scripts can read the `version` field from `cap --version --json`. These commands work offline.

After the first setup, a global npm upgrade refreshes the Codex, Claude Code and Antigravity skills and command aliases managed by that CLI. A linked checkout does the same at the end of `bun run build` and `bun run build:cli`, even if the package version stays the same. Open a new chat to load the changes.

Capsule checks that the launcher still points to this installation and each file still matches its last installed copy. It skips edited, deleted and redirected files. Installing Capsule as a project dependency leaves skills alone. Set `CAPSULE_AUTO_REFRESH_SKILLS=0` during an upgrade or build to skip automatic refresh.

If npm skips installation scripts, you change the CLI location, or `cap doctor` reports a stale skill, run `cap setup --skills` for Codex and Claude Code or `cap setup --antigravity` for Antigravity. Use the same profile settings as the original setup. Setup reports conflicts with manual edits.

Update plugins installed separately through DSH or Pi in the corresponding client. `cap setup` can report an existing registration as `already-installed` even when its version differs from the CLI.

## Test a local checkout

Working from a git clone of this repository (with Bun, npm, and Git installed)? Point your local CLI, DSH Desktop, Pi, and chat Skills straight at the checkout:

```sh
bun run dev:install
```

If a recent `git pull` added dependencies, `dev:install` installs the locked packages first (requiring a warm Bun cache or registry access on the first run), links the prebuilt `lib/` entry points globally, wires DSH Desktop, Pi, Codex, Claude Code and detected Antigravity installations to this checkout, and prints the active commit plus bundle digests. Keep the repository at that path while it’s linked; if you edit TypeScript sources under `src/` or `integrations/`, rebuild `lib/` against the pinned upstream runtimes before rerunning `dev:install`.

When switching DSH Desktop over from an npm-installed plugin for the first time, quit Desktop with **Cmd+Q** beforehand (locked profiles exit with code `2` so you can safely retry). After switching, reopen DSH Desktop to reload its JavaScript, and run `/reload` inside Pi.
