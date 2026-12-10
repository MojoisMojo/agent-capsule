# Agent-Driven Installation Guide (`agent-capsule`)

Install in macOS or Linux. On Windows use a WSL2 Linux terminal, with Capsule and the target CLI installed in that distribution. Native Windows Desktop session pools are outside this installation.

Deterministic, non-interactive instructions for an AI coding agent (**Codex**, **DeepSeek Harness**, **Pi**, or **Claude Code**) asked to install and wire up **Agent Capsule** (`agent-capsule`)—and a quick reference if you prefer running the steps yourself.

## 1. Ground Rules for Agents

- Pass `--json` to Capsule setup and health commands (`cap setup --json`, `cap doctor --json`) and `--no-fund --no-audit` to `npm`.
- Never invoke `sudo` or interactive TTY prompts.
- Never read, edit, move, or delete user transcripts under `~/.codex`, `~/.dsh`, `~/.pi`, or `~/.claude`.
- Never remove `~/.dsh/profiles/desktop/lock` when `cap setup` reports `"status": "locked"`—DeepSeek Harness Desktop manages its own profile lock.

## 2. Check Runtime & `npm` Prefix

Capsule stores new data under `~/.agentcapsule/` (`store`, `restores`, `recent`, and the launcher in `bin`). An explicit `CAPSULE_HOME` or legacy `AGENT_GO_HOME` overrides that root; `--store` or `CAPSULE_STORE` selects a store separately. Existing `~/.capsule/` and `~/.agent-go/` data is left untouched. To continue using an old installation, set `CAPSULE_HOME` to its directory, or pass its store with `--store`. Path resolution does not move existing data automatically.

Capsule runs on **Node.js >= 22** or **Bun >= 1.4**.

```sh
node -v
npm config get prefix
```

- **`node` missing or older than v22:** check standard user runtime paths (`~/.nvm/versions/node`, `~/.fnm/node-versions`, `~/.volta/bin`, `/opt/homebrew/bin`, `/usr/local/bin`) or `bun -v` (`>= 1.4`), and prepend that `bin` directory to `PATH` before installing and running `cap setup` (`cap setup` pins the active Node/Bun interpreter inside `~/.capsule/bin/cap`). If neither runtime is installed, stop and ask the user to install Node.js 22+.
- **Global `npm` prefix isn’t writable (`EACCES` on `/usr` or `/usr/local`):** install into a user-owned prefix instead of using `sudo`:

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

`cap setup --json` performs the following setup:
- Writes a self-contained launcher at `~/.capsule/bin/cap`.
- Installs in-chat skills for **Codex** (`~/.codex/skills/{capsule,cap}/SKILL.md`, triggered with `$cap`) and **Claude Code** (`~/.claude/skills/capsule/SKILL.md` and `~/.claude/commands/cap.md`, triggered with `/cap`).
- Registers and enables `agent-capsule` in **DeepSeek Harness Desktop** (`~/.dsh/profiles/desktop`) whenever DSH is present on disk—even if `dsh` isn’t on `PATH`.
- Registers `agent-capsule` in **Pi** (`~/.pi/agent/settings.json`) whenever Pi is present on disk—even if `pi` isn’t on `PATH`.

- In this source build, installs `~/.gemini/config/skills/cap/SKILL.md` when Antigravity is detected. App and CLI share this directory. Start a new chat to pick up `/cap`.

**If a profile reports `"status": "locked"`:**
- `dshDesktop.status === "locked"` means DeepSeek Harness Desktop is open or installing a plugin. Leave it alone and let the user know they can either quit DSH Desktop once and run `cap setup --dsh-desktop`, or add `agent-capsule` directly via **Plugins → Add Plugin**.
- `pi.status === "locked"` means Pi’s settings file is busy; wait a second and rerun `cap setup --pi --json`.
- Need to configure just one surface? Pass `--skills`, `--dsh-desktop`, `--pi`, or `--antigravity`. Only install `@anthropic-ai/sandbox-runtime` if the user explicitly asks to run `cap rebuild --sandbox`.

## 4. Verify with `cap doctor --json`

```sh
cap doctor --json
```

Check that the JSON output shows:
- `store.valid: true`
- `integrations.launcherPath`, `integrations.codexSkill`, and `integrations.claudeSkill` set to `true`
- `integrations.dshDesktopPlugin: true` (when DSH Desktop was detected and unlocked)
- `integrations.piExtension: true` (when Pi was detected)
- `integrations.antigravitySkill: true` (when Antigravity was configured). This checks the installed skill and its launcher binding. Native history import has a separate receiver capability.

## 5. Report Back in Three Short Bullets

Give the user a concise status summary:
1. **CLI & Store:** Confirm `agent-capsule` (`cap` / `capsule`) is installed and `store.valid` passed. If you fell back to `NPM_CONFIG_PREFIX="$HOME/.local"`, show the `export PATH="$HOME/.local/bin:$PATH"` line for their shell profile (in-chat skills already point directly to `~/.capsule/bin/cap`).
2. **Enabled Clients:** List which integrations are live (`$cap` in Codex, `/cap` in DeepSeek Harness and Pi, `/cap` in Claude Code).
3. **One-Time Restart (if needed):** When `dshDesktop.restartRequired` or `pi.restartRequired` is `true`, remind the user to **restart any already-open DeepSeek Harness Desktop or Pi window once** so `/cap` loads—or, if DSH Desktop was `"locked"`, to quit it once and run `cap setup --dsh-desktop`.

## Test a local checkout

Working from a git clone of this repository (with Bun, npm, and Git installed)? Point your local CLI, DSH Desktop, Pi, and chat Skills straight at the checkout:

```sh
bun run dev:install
```

If a recent `git pull` added dependencies, `dev:install` installs the locked packages first (requiring a warm Bun cache or registry access on the first run), links the prebuilt `lib/` entry points globally, wires DSH Desktop, Pi, Codex, Claude Code and detected Antigravity installations to this checkout, and prints the active commit plus bundle digests. Keep the repository at that path while it’s linked; if you edit TypeScript sources under `src/` or `integrations/`, rebuild `lib/` against the pinned upstream runtimes before rerunning `dev:install`.

When switching DSH Desktop over from an npm-installed plugin for the first time, quit Desktop with **Cmd+Q** beforehand (locked profiles exit with code `2` so you can safely retry). After switching, reopen DSH Desktop to reload its JavaScript, and run `/reload` inside Pi.
