# Agent-Driven Installation Guide (`agent-capsule`)

Paste this prompt into **DeepSeek Harness Desktop or Web**.

> Use the built-in `plugin_manager` with `action: install_bundle`, `target: agent-capsule` and `enabled: true` to install Capsule here and report the result without running shell commands.

You can also enable `agent-capsule` under **Plugins → Add Plugin**. Wait a few seconds, then try `/cap`. Stop here to avoid repeated **Workspace Write** prompts from shell commands.

Install in macOS or Linux. On Windows use a WSL2 Linux terminal, with Capsule and the target CLI installed in that distribution. Native Windows Desktop session pools are outside this installation.

Follow the steps below in a terminal or with **Codex**, **Pi**, or **Claude Code** to install the CLI and configure detected clients.

## 1. Ground Rules for Agents

- Pass `--json` to Capsule setup and health commands and `--no-fund --no-audit` to `npm`.
- Never invoke `sudo` or interactive TTY prompts.
- Never read, edit, move, or delete user transcripts under `~/.codex`, `~/.dsh`, `~/.pi`, or `~/.claude`.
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
- Installs `agent-capsule` in **DSH Desktop** through its bundled CLI. Open Desktop once and quit it fully before setup. If the CLI is missing, use **Plugins → Add Plugin** in Desktop.
- Configures **DSH Web** independently using the npm `dsh` CLI and `pnpm`. A running Web instance loads the plugin within seconds.
- Registers `agent-capsule` in **Pi** (`~/.pi/agent/settings.json`) whenever Pi is present on disk—even if `pi` isn’t on `PATH`.

- In this source build, installs `~/.gemini/config/skills/cap/SKILL.md` when Antigravity is detected. App and CLI share this directory. Start a new chat to pick up `/cap`.

**If a profile reports `"status": "locked"`:**
- `dshDesktop.status === "locked"` means DeepSeek Harness Desktop is open or installing a plugin. Leave it alone and let the user know they can either quit DSH Desktop once and run `cap setup --dsh-desktop`, or add `agent-capsule` directly via **Plugins → Add Plugin**.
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
- `integrations.antigravitySkill: true` (when Antigravity was configured). This checks the installed skill and its launcher binding. Native history import has a separate receiver capability.

## 5. Report Back in Three Short Bullets

Give the user a concise status summary:
1. **CLI & Store:** Confirm `agent-capsule` (`cap` / `capsule`) is installed and `store.valid` passed. If you fell back to `NPM_CONFIG_PREFIX="$HOME/.local"`, show the `export PATH="$HOME/.local/bin:$PATH"` line for their shell profile (in-chat skills already point directly to `~/.capsule/bin/cap`).
2. **Enabled Clients:** List which integrations are live (`$cap` in Codex, `/cap` in DeepSeek Harness and Pi, `/cap` in Claude Code).
3. **One-Time Restart (if needed):** When `dshDesktop.restartRequired` or `pi.restartRequired` is `true`, remind the user to **restart any already-open DeepSeek Harness Desktop or Pi window once** so `/cap` loads—or, if DSH Desktop was `"locked"`, to quit it once and run `cap setup --dsh-desktop`.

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
