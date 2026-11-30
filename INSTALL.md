# Agent-Driven Installation Guide (`agent-capsule`)

This file contains deterministic, non-interactive instructions for an AI coding agent (**Codex**, **DeepSeek Harness**, **Pi**, or **Claude Code**) asked by a user to install and configure **Agent Capsule** (`agent-capsule`).

## 1. Non-Interactive & Safety Rules

- Always pass `--json` to Capsule setup and diagnostic commands (`cap setup --json`, `cap doctor --json`) and pass `--no-fund --no-audit` to `npm`.
- Never run `sudo` or interactive TTY prompts.
- Never read, modify, move, or delete user conversation transcripts under `~/.codex`, `~/.dsh`, `~/.pi`, or `~/.claude`.
- Never delete `~/.dsh/profiles/desktop/lock` if `cap setup` reports `"status": "locked"`—DeepSeek Harness Desktop owns stale profile-lock recovery.

## 2. Check Runtime & Writable `npm` Prefix

Capsule requires **Node.js >= 22** or **Bun >= 1.4**.

```sh
node -v
npm config get prefix
```

- **If `node` on `PATH` is missing or older than `v22`:** check common user runtime locations (`~/.nvm/versions/node`, `~/.fnm/node-versions`, `~/.volta/bin`, `/opt/homebrew/bin`, `/usr/local/bin`) or `bun -v` (`>= 1.4`), and prepend that runtime's `bin` directory to `PATH` for the install and `cap setup` step (`cap setup` permanently binds the active Node/Bun interpreter into `~/.capsule/bin/cap`). If none exists, stop and ask the user to install Node.js 22+.
- **If the global `npm` prefix is not writable by the current user (`EACCES` on `/usr` or `/usr/local`):** do not use `sudo`. Install into a user-owned prefix instead:

```sh
mkdir -p "$HOME/.local"
NPM_CONFIG_PREFIX="$HOME/.local" npm install -g agent-capsule --no-fund --no-audit
export PATH="$HOME/.local/bin:$PATH"
```

## 3. Install `agent-capsule` & Configure Detected Harnesses

1. Install from the public npm registry:

```sh
npm install -g agent-capsule --no-fund --no-audit
```

If `registry.npmjs.org` times out or is unreachable in the user's network, retry once against `npmmirror`:

```sh
npm install -g agent-capsule --registry=https://registry.npmmirror.com --no-fund --no-audit
```

2. Wire companion chat skills and detected host profiles in one non-interactive pass:

```sh
cap setup --json
```

What `cap setup --json` configures automatically:
- Writes an executable self-contained launcher at `~/.capsule/bin/cap`.
- Installs companion chat skills for **Codex** (`~/.codex/skills/{capsule,cap}/SKILL.md`, invoked via `$cap`) and **Claude Code** (`~/.claude/skills/capsule/SKILL.md` and `~/.claude/commands/cap.md`, invoked via `/cap`).
- Registers and enables `agent-capsule` in **DeepSeek Harness Desktop** (`~/.dsh/profiles/desktop`) when DSH is detected—even when no `dsh` CLI binary is on `PATH`.
- Registers `agent-capsule` in **Pi** (`~/.pi/agent/settings.json`) when Pi is detected—even when no `pi` CLI binary is on `PATH`.

*Handling `"status": "locked"`*:
- If `dshDesktop.status === "locked"`, DeepSeek Harness Desktop is currently open or running a package operation. Leave it untouched and tell the user either to quit DeepSeek Harness Desktop once and run `cap setup --dsh-desktop`, or to add `agent-capsule` inside **Plugins → Add Plugin**.
- If `pi.status === "locked"`, wait a moment and rerun `cap setup --pi --json`.
- Selective flags `--skills`, `--dsh-desktop`, and `--pi` are available when targeting a single host. Only install `@anthropic-ai/sandbox-runtime` if the user explicitly asks to run `cap rebuild --sandbox`.

## 4. Verify with `cap doctor --json`

Run:

```sh
cap doctor --json
```

Confirm in the JSON output:
- `store.valid` is `true`.
- `integrations.launcherPath`, `integrations.codexSkill`, and `integrations.claudeSkill` are `true`.
- `integrations.dshDesktopPlugin` is `true` if DeepSeek Harness was detected and unlocked.
- `integrations.piExtension` is `true` if Pi was detected.

## 5. Concise 3-Bullet User Report

Report back to the user in three short bullets:
1. **CLI & Store:** Confirm `agent-capsule` (`cap` / `capsule`) is installed and `store.valid` passed (if you used `NPM_CONFIG_PREFIX="$HOME/.local"`, show the one-line `export PATH="$HOME/.local/bin:$PATH"` to add to their shell profile, noting chat skills already use `~/.capsule/bin/cap` directly).
2. **Active Integrations:** List which chat integrations are ready (`$cap` in Codex, `/cap` in DeepSeek Harness and Pi, `/cap` in Claude Code).
3. **Restart / Lock Notice:** If `dshDesktop.restartRequired` or `pi.restartRequired` was `true`, tell the user to **restart any already-open DeepSeek Harness Desktop or Pi app once** so `/cap` appears in the chat bar (or, if `dshDesktop.status` was `"locked"`, to quit DSH Desktop once and run `cap setup --dsh-desktop`).

## Test a local checkout

After pulling this repository, run the following from its root on macOS with Bun, npm and Git installed. If a pull added a runtime dependency, the script installs the locked dependencies before switching any launcher. The first installation needs a populated Bun cache or registry access.

```sh
bun run dev:install
```

This uses the committed `lib/` artifacts, links the global CLI, registers the same checkout in DSH Desktop and Pi, and binds the Codex and Claude skills to its launcher. It prints the checkout commit and local bundle digests. Keep the checkout at that path. If you edit the sources, rebuild `lib/` with the pinned runtimes before installing.

Quit DSH Desktop with **Cmd+Q** before switching its profile from an npm installation. Once it points to the checkout, subsequent installs can run while Desktop is open. Quit and reopen Desktop to reload its JavaScript. Use `/reload` in Pi. A locked profile returns exit code 2 and can be retried with the same command.
