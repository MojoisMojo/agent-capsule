# Agent-Driven Installation Guide (`agent-capsule`)

Read this guide when a user asks you to install, configure, or update **Agent Capsule**. Follow the route that matches the client you are running in.

For native Windows, use the Windows steps below and stop there. For Linux, macOS or a client running inside WSL2, continue to **Route by Host**. Install into the environment where the client runs.

If setup cannot write a protected Skill directory, even if it reports `ENOENT` while creating it, check the target and request one-time permission for that setup command with the installed launcher. If permission is unavailable, report which clients still need setup. Never switch profiles, weaken the sandbox or reinstall to work around the restriction. Only report verified clients as ready.

## Native Windows history setup

Use PowerShell with Node.js 22.13+ (24 recommended) and npm. Use the `.cmd` launchers to avoid PowerShell script policy issues. Do not change the execution policy or use administrator privileges. This route installs history Skills for Codex, Claude Code and detected Antigravity clients. Leave Pi and DSH plugins and migration workflows to WSL2.

1. Check `node --version`, `npm.cmd --version`, `npm.cmd ls -g agent-capsule --depth=0` and `Get-Command cap.cmd -ErrorAction SilentlyContinue`. For an existing install, check the current version against `npm.cmd view agent-capsule@latest version`. Ask before upgrading. Do not replace a different program named cap.
2. For a new installation, run `npm.cmd install -g agent-capsule@latest --no-audit --no-fund`. If the user supplied a trusted local npm tarball, substitute its quoted path for the package specifier. Install with npm so runtime dependencies are included. If the global prefix is not writable, set `$env:npm_config_prefix = Join-Path $env:LOCALAPPDATA 'AgentCapsule\npm'` for this process, retry and use the same environment in step 3. No system PATH change is needed.
3. Run the installed launcher, using the prefix from `npm.cmd prefix -g` in the same shell. Stop on any command failure. Include `--antigravity` when setting up that client explicitly.

```powershell
$prefix = npm.cmd prefix -g
if ($LASTEXITCODE -ne 0 -or !$prefix) { throw 'Could not locate npm prefix' }
$cap = Join-Path $prefix 'cap.cmd'
$setup = & $cap setup --skills --json | ConvertFrom-Json
if ($LASTEXITCODE -ne 0 -or !$setup.command) { throw 'Capsule setup failed' }
& $setup.command recall --help
if ($LASTEXITCODE -ne 0) { throw 'History launcher verification failed' }
```

4. Check that help lists `export` and `--index`. Report the ready clients from `$setup.hosts`. If history support is missing, explain the version limitation. Do not run `cap doctor` or `cap update` on native Windows. Do not collect during installation.
5. In the user's language suggest opening a fresh chat if needed, then asking “Package this computer’s chats so I can look back on them” or “把这台电脑的聊天都打包，方便我回顾”. Once the receipt arrives, they can ask about earlier decisions directly.

## Route by Host

- **Running in DeepSeek Harness Web?** Keep Web running, and inspect both the CLI and the active Web profile **before making any writes**—they can be on different versions, or only one may be installed.

  1. **Check current state (read-only first).**
     - Locate `cap` and check the global `agent-capsule` npm package. If `cap` is installed, check its version as described in **Updating Capsule** and run `cap doctor --json`.
     - Independently inspect `$DSH_PROFILE_DIR` (normally `$DSH_HOME/profiles/web`): read the `agent-capsule` dependency and `dsh.profile.bundles` in `package.json`, plus the installed version in `node_modules/agent-capsule/package.json`.
     - Prefer read-only checks under current permissions. Only if those checks are inconclusive, call `plugin_manager` with `list_bundles` (if available). Never assume a clean slate when a check fails.

  2. **Take the first matching branch:**
     - **Disabled or unverified plugin.** If the dependency is present but omitted from `dsh.profile.bundles`, or a profile override disables it, leave it disabled. If you cannot verify a declared plugin, report the uncertainty. Stop without changing the profile in either case.
     - **User asked to check for updates or upgrade an existing installation.** Follow **Updating Capsule** below for the global CLI or standalone Web plugin. After an upgrade, verify the Web plugin version. If the version is current and the user requested setup, continue with the matching step below.
     - **Enabled plugin older than the CLI.** Run `cap setup --dsh-profile web --json && cap doctor --json`. If an older CLI left the plugin unchanged, report the mismatch and follow the DSH plugin steps in **Updating Capsule**.
     - **Other installed plugin.** Leave a current or newer plugin in place. Report any failed health checks. A standalone Web plugin works without the CLI. Only install a CLI separately if the user asks for it or for companion clients.
     - **Plugin absent, compatible CLI installed (`1.2.2+`):** Run `cap setup --json && cap doctor --json`.
     - **Both absent:** Verify **Node.js 22+**, `npm`, `dsh`, and `pnpm` are available, then run this single combined command (do not split it):

       ```sh
       npm install -g 'agent-capsule@^1.2.2' --no-fund --no-audit && cap setup --json && cap doctor --json
       ```

  3. **Handle sandbox prompts cleanly.** **Workspace Write** can block global npm writes (sometimes surfacing as `EROFS`, or as `ENOENT` creating the global prefix while failing to write npm logs—`ENOENT` alone does not prove the cause). Once you confirm a sandbox block, explain what will be installed and which client configs will be updated, then request **one-time approval** to retry the exact same command. Do not probe additional write paths, stop if declined, and leave npm install-script permissions unchanged. If no host shell or approval flow is available, give the user the matching command to run in a terminal on the Web host under the same user and DSH home.

  4. **Report and verify.** Summarize configured clients and any blockers from the checks above (`dshWeb.status` and `integrations.dshWebPlugin` for Web). Only report a shared skill launcher when `integrations.launcherPath` is `true`. Ask the user to run `/cap sessions` in a new chat—either a session list or an explicit empty result confirms the plugin loaded. Reserve extra plugin queries (such as `list_plugins`) for troubleshooting a failed check; if Web reports a missing `canonicalHeader`, check the plugin’s own version. Upgrade an enabled legacy plugin to `1.2.2` or a newer compatible `1.x` release using the steps above.

- **Running in DeepSeek Harness Desktop?** For Desktop alone, open **Plugins → Add Plugin** and install or update using the exact `agent-capsule@<version>` from npm (confirming replacement and install-script approvals when updating). To also wire up the global CLI or companion clients, open Desktop once, quit it completely, follow the CLI install or **Updating Capsule** steps below, then reopen Desktop and verify with `/cap sessions` in a new chat.

- **Running in Codex, Claude Code, Pi, Antigravity, or a terminal?**
  Follow **Steps 1–5** below for initial installation. For installed copies, follow **Updating Capsule** below. For a standalone Pi plugin, `/cap update` gives the exact package and scope. Preserve resource filters and run `/reload`.

  *(Native plugin shortcuts also work without a pre-installed CLI: `pi install npm:agent-capsule` in Pi, `/plugin marketplace add agentcapsule/agent-capsule` + `/plugin install agent-capsule@agent-capsule` in Claude Code, copying `integrations/antigravity/` into `~/.gemini/config/plugins/agent-capsule` for Antigravity, or installing the complete Skill directory including `recall/README.md`. Prefer `cap setup --skills` for a launcher bound to the installed runtime.)*

## Updating Capsule

`cap setup` syncs enabled plugins and Skills to the running CLI version—it does not upgrade Capsule itself.

- **Check for updates:** Run `cap update --check --json` (pass `--latest` or `--next` to select a channel; `--check` and `--json` are always read-only, even with `--yes`). For an older CLI or plugin without an update command, read the version from the installed `agent-capsule/package.json` belonging to that launcher or host profile. This works with 1.1.0, which also lacks `cap --version`. Compare it with `npm view agent-capsule@latest version` (use `@next` for a prerelease).
- **Confirm first:** When Capsule is behind, show the current and target versions and ask whether to update. Keep disabled plugins and DSH Desktop lock files untouched.
- **Global CLI:** After confirmation, run `cap update --yes --expected VERSION && cap doctor --json` with the same launcher and channel flag. Update runs setup automatically. For a legacy global CLI, run `npm install -g --prefix "PREFIX" agent-capsule@VERSION --no-fund --no-audit`, substituting its original npm prefix and the confirmed exact version. Then run `cap setup --json && cap doctor --json` with that prefix’s upgraded CLI.
- **DSH / Pi plugin or checkout:** In a plugin with `/cap update`, use it to check the running installation. For an older plugin, use the installed and published versions from the check above. For DSH, enter the exact `agent-capsule@<version>` to avoid pnpm's 24-hour `minimumReleaseAge` window, confirm replacement, approve install scripts, and reload; for Pi, update the package while preserving resource filters and `/reload`; for a checkout, pull the release and rebuild.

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

For a later `cap update`, keep the prefix’s `bin/cap` link in place. Capsule uses it to verify the original installation when npm now defaults to another prefix.

## 3. Install & Wire Up Installed Clients

1. Install `agent-capsule` with npm. When the user supplied a trusted npm tarball, substitute its quoted path for `agent-capsule` and keep that source on retry. Do not switch to a registry release in its place.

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

`cap setup --json` configures detected clients and respects disabled extensions. Setup offers a CLI update only in an interactive terminal. In scripts and pipelines, use `cap update --check --json` to check explicitly.
- Writes a self-contained launcher at `~/.capsule/bin/cap` when installing skills.
- Installs in-chat skills for **Codex** (`~/.codex/skills/{capsule,cap}/SKILL.md`, triggered with `$cap`) and **Claude Code** (`~/.claude/skills/capsule/SKILL.md` and `~/.claude/commands/cap.md`, triggered with `/cap`).
- Installs `agent-capsule` in **DSH Desktop** through its bundled CLI. Open Desktop once and quit it fully before setup. If the CLI is missing or Desktop is open, use **Plugins → Add Plugin** in Desktop.
- Configures **DSH Web** independently using the npm `dsh` CLI and `pnpm`. A running Web instance loads the plugin within seconds.
- Registers `agent-capsule` in **Pi** (`~/.pi/agent/settings.json`) whenever Pi is present on disk—even if `pi` isn’t on `PATH`.
- Installs `~/.gemini/config/skills/cap/SKILL.md` when **Antigravity** is detected (shared by Desktop and CLI; start a new chat or run `/skills reload` to pick up `/cap`).

**If a profile reports `"status": "locked"`:**
- `dshDesktop.status === "locked"` means DeepSeek Harness Desktop is open or installing a plugin. Leave it alone and let the user know they can either quit DSH Desktop once and run `cap setup --dsh-desktop`, or enter `agent-capsule@VERSION` in **Plugins → Add Plugin** inside Desktop, using the exact CLI version and reviewing replacement and script approvals.
- `pi.status === "locked"` means Pi’s settings file is busy; wait a second and rerun `cap setup --pi --json`.
- Use `--skills` for Codex, Claude Code and any detected Antigravity installation. Use `--antigravity` for Antigravity alone. Plugin options are `--dsh-desktop`, `--dsh-profile web` and `--pi`. Only install `@anthropic-ai/sandbox-runtime` if the user explicitly asks to run `cap rebuild --sandbox`.

## 4. Verify with `cap doctor --json`

```sh
cap doctor --json
```

Check that the JSON output shows:
- `store.valid: true`. Before first use, `store.initialized: false` means the store is empty. Doctor leaves it uncreated.
- `integrations.launcherPath` and the relevant `integrations.codexSkill` or `integrations.claudeSkill` set to `true` for configured skills
- `integrations.dshDesktopPlugin` and `integrations.dshWebPlugin` set to `true` for the profiles where Capsule is enabled
- `integrations.piExtension: true` (when the Pi extension is enabled)
- `integrations.antigravitySkill: true` (when Antigravity was configured)

Runtime command logs rotate under `~/.capsule/logs/` (home paths are folded to `~`, and recognized secrets and chat bodies are filtered). When filing a bug report, run `cap doctor --report` (alias `--log`, optionally `-n <count>`) to print environment diagnostics alongside recent log entries.

## 5. First-Run Handshake (Report Back)

Give the user a concise 4-point summary so they know exactly how to start:
1. **CLI & Store:** Confirm `agent-capsule` (`cap` / `capsule`) is installed and `store.valid` passed. If you fell back to `NPM_CONFIG_PREFIX="$HOME/.local"`, show the `export PATH="$HOME/.local/bin:$PATH"` line for their shell profile (in-chat skills already point directly to `~/.capsule/bin/cap`).
2. **Connected Clients:** List each configured client and its trigger (`$cap` in Codex, `/cap` in DeepSeek Harness, Pi, Claude Code, and Antigravity), plus any skipped or `"locked"` items and how to finish them.
3. **Reload / New Chat:** Remind the user that **Codex, Claude Code, and Antigravity require opening a new chat** for newly installed Skills to appear, while **DSH Desktop and Pi** require a one-time restart (or `/reload` in Pi) when `restartRequired` is `true`.
4. **First Prompt to Try:** In the user’s language suggest “Use cap to package this computer’s chats so I can look back on them” or “用 cap 把这台电脑的聊天都打包，方便我回顾” for Codex, Claude Code and Antigravity. For Pi or DSH use `/cap recall export --index`. Mention that they can then ask about earlier chats directly. Never collect during installation.

## Refresh skills and plugins

Run `cap --version` (`cap -v`) to print the local version (`--json` exposes the `version` field).

Interactive CLI runs check npm in the background at most once every 24 hours per channel (`latest` for stable, `next` for prereleases), caching results under `~/.capsule/update-check/`. Newer releases appear on stderr after a successful command; `--json`, non-TTY streams, `CI`, `CAPSULE_NO_UPDATE_CHECK=1`, `CAPSULE_OFFLINE=1` (`npm_config_offline=true`), and offline hosts suppress checks and notices. Hints follow the active installation source (see [Updating Capsule](#updating-capsule)).

Global npm upgrades and linked checkout builds refresh Skills and command aliases managed by that installation (skipping manually edited, deleted, or redirected files; set `CAPSULE_AUTO_REFRESH_SKILLS=0` to disable). Run `cap setup --skills` (or `--antigravity`) if skills need re-syncing, and open a new chat to load updates.

`cap update` automatically syncs enabled DSH and Pi plugins. Run `cap setup` separately after a manual npm upgrade. If Pi was open during the upgrade, run `/reload` in Pi or restart it to load the new extension, even when setup reports `already-installed`. Check `pi.restartRequired` in JSON output. Setup upgrades older enabled plugins, leaves current/newer or disabled plugins alone, and asks you to quit Desktop if its profile is `locked`. Never remove a profile lock by hand.

## Test a local checkout

Working from a git clone of this repository (with Bun, npm, and Git installed)? Point your local CLI, DSH Desktop, Pi, and chat Skills straight at the checkout:

```sh
bun run dev:install
```

If a recent `git pull` added dependencies, `dev:install` installs the locked packages first (requiring a warm Bun cache or registry access on the first run), rebuilds missing CLI or integration entry points, links the CLI globally, connects DSH Desktop, Pi, Codex, Claude Code and detected Antigravity installations to this checkout while respecting disabled plugins, and prints the active commit plus bundle digests. Keep the repository at that path while it’s linked; if you edit TypeScript sources under `src/` or `integrations/`, rebuild `lib/` against the pinned upstream runtimes before rerunning `dev:install`.

When switching DSH Desktop over from an npm-installed plugin for the first time, quit Desktop with **Cmd+Q** beforehand (locked profiles exit with code `2` so you can safely retry). After switching, reopen DSH Desktop to reload its JavaScript, and run `/reload` inside Pi.
