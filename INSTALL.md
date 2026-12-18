# Agent-Driven Installation Guide (`agent-capsule`)

Read this guide when a user asks you to install, configure, or update **Agent Capsule**. Follow the route that matches the client you are running in.

Install in macOS or Linux. On Windows use a WSL2 Linux terminal, with Capsule and the target CLI installed in that distribution. Native Windows Desktop session pools are outside this installation.

## Route by Host

- **Running in DeepSeek Harness Web?** Keep Web running, and inspect both the CLI and the active Web profile **before making any writes**—they can be on different versions, or only one may be installed.

  1. **Check current state (read-only first).**
     - Locate `cap` and check the global `agent-capsule` npm package. If `cap` is installed, run `cap --version --json` and `cap doctor --json`.
     - Independently inspect `$DSH_PROFILE_DIR` (normally `$DSH_HOME/profiles/web`): read the `agent-capsule` dependency and `dsh.profile.bundles` in `package.json`, plus the installed version in `node_modules/agent-capsule/package.json`.
     - Prefer read-only checks under current permissions. Only if those checks are inconclusive, call `plugin_manager` with `list_bundles` (if available). Never assume a clean slate when a check fails.

  2. **Take the first matching branch:**
     - **Disabled or unverified plugin.** If the dependency is present but omitted from `dsh.profile.bundles`, or a profile override disables it, leave it disabled. If you cannot verify a declared plugin, report the uncertainty. Stop without changing the profile in either case.
     - **User explicitly asked to update/upgrade Agent Capsule.** For a standalone Web plugin, run `/cap update`. After confirmation, enter the exact reported `agent-capsule@<version>` in **Plugins → Add Plugin**, confirm replacement, review install-script approvals, and reload. With a global CLI, follow the upgrade steps below and verify the Web plugin version.
     - **Enabled plugin older than the CLI.** Run `cap setup --dsh-profile web --json && cap doctor --json`. Check the installed version again. If an older CLI left the plugin unchanged, report the mismatch and follow the exact-version plugin steps above.
     - **Other installed plugin.** Leave a current or newer plugin in place. Report any failed health checks. A standalone Web plugin works without the CLI. Only install a CLI separately if the user asks for it or for companion clients.
     - **Plugin absent, compatible CLI installed (`1.2.2+`):** Run `cap setup --json && cap doctor --json`.
     - **Both absent:** Verify **Node.js 22+**, `npm`, `dsh`, and `pnpm` are available, then run this single combined command (do not split it):

       ```sh
       npm install -g 'agent-capsule@^1.2.2' --no-fund --no-audit && cap setup --json && cap doctor --json
       ```

  3. **Handle sandbox prompts cleanly.** **Workspace Write** can block global npm writes (sometimes surfacing as `EROFS`, or as `ENOENT` creating the global prefix while failing to write npm logs—`ENOENT` alone does not prove the cause). Once you confirm a sandbox block, explain what will be installed and which client configs will be updated, then request **one-time approval** to retry the exact same command. Do not probe additional write paths, stop if declined, and leave npm install-script permissions unchanged. If no host shell or approval flow is available, give the user the matching command to run in a terminal on the Web host under the same user and DSH home.

  4. **Report and verify.** Summarize configured clients and any blockers from the checks above (`dshWeb.status` and `integrations.dshWebPlugin` for Web). Only report a shared skill launcher when `integrations.launcherPath` is `true`. Ask the user to run `/cap sessions` in a new chat—either a session list or an explicit empty result confirms the plugin loaded. Reserve extra plugin queries (such as `list_plugins`) for troubleshooting a failed check; if Web reports a missing `canonicalHeader`, check the plugin’s own version. Upgrade an enabled legacy plugin to `1.2.2` or a newer compatible `1.x` release using the steps above.

- **Running in DeepSeek Harness Desktop?** For Desktop alone, guide the user to **Plugins → Add Plugin** and install `agent-capsule@<version>` using the exact published version from the desired npm channel. If they also want the global CLI or companion clients, ask them to open Desktop once, quit it completely, follow the CLI installation steps below, and reopen Desktop, then verify in a new chat with `/cap sessions`. To update an existing installation, use **Plugins → Add Plugin** with the exact `agent-capsule@<version>` for Desktop alone, confirm replacement and review install-script approvals, or quit Desktop completely, follow the global CLI upgrade steps below, and reopen Desktop.

- **Running in Codex, Claude Code, Pi, Antigravity, or a terminal?**
  Follow **Steps 1–5** below for initial installation. For installed copies, follow **Updating Capsule** below. For a standalone Pi plugin, `/cap update` gives the exact package and scope. Preserve resource filters and run `/reload`.

  *(Native plugin shortcuts also work without a pre-installed CLI: `pi install npm:agent-capsule` in Pi, `/plugin marketplace add agentcapsule/agent-capsule` + `/plugin install agent-capsule@agent-capsule` in Claude Code, copying `integrations/antigravity/` into `~/.gemini/config/plugins/agent-capsule` for Antigravity, or copying `skills/{codex,claude,antigravity}/SKILL.md`—each Skill knows how to bootstrap `agent-capsule` if `cap` is missing.)*

## Updating Capsule

`cap setup` synchronizes enabled plugins and Skills to the running CLI version. A successful setup can still leave the CLI behind the published release. `cap update --check --json` returns the current version, channel, installation source, and whether a newer release is available. A failed or offline check returns `updateAvailable: null`. Both `--check` and `--json` are read-only, including with `--yes`.

Stable installations follow `latest` and prereleases follow `next`. Pass `--latest` or `--next` to select a channel explicitly. If an older CLI lacks the update command, compare `cap --version --json` with `npm view agent-capsule@latest version` (or `agent-capsule@next` on the prerelease channel).

When an installed copy is behind, tell the user the current and target versions and ask whether to update. After confirmation, use the same CLI launcher throughout. For a global CLI run `cap update --yes --expected VERSION && cap doctor --json`, replacing `VERSION` with the confirmed target and passing the checked channel. A changed channel version requires a new confirmation. Update includes setup and runs it with the newly installed CLI. For older CLIs without this command, install the confirmed exact npm version and run `cap setup --json && cap doctor --json`. Report the version change and any locked or disabled integrations. Use the npm prefix or registry fallbacks below if needed.

In a terminal, `cap update` offers to install a newer global CLI and runs setup with the upgraded package. Use `cap update -y` for an already authorized unattended upgrade. In a noninteractive shell, omitting `--yes` prints the command to run. When integrations are already current, interactive `cap setup` also offers the upgrade. JSON setup, CI and offline setup skip that prompt.

For DSH and Pi, `/cap update` checks the running installation without using model tokens. If an older plugin lacks that command, read its installed package version and resolve the desired npm channel as above. Use the exact package and source-specific instructions it returns. DSH's pnpm 24-hour `minimumReleaseAge` can select an older version for a floating spec. Enter the exact reported version, confirm replacement and review install-script approvals. Keep disabled plugins disabled and leave DSH Desktop profile locks to Desktop. For a checkout, update its source to the indicated release and rebuild.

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

## 5. First-Run Handshake (Report Back)

Give the user a concise 4-point summary so they know exactly how to start:
1. **CLI & Store:** Confirm `agent-capsule` (`cap` / `capsule`) is installed and `store.valid` passed. If you fell back to `NPM_CONFIG_PREFIX="$HOME/.local"`, show the `export PATH="$HOME/.local/bin:$PATH"` line for their shell profile (in-chat skills already point directly to `~/.capsule/bin/cap`).
2. **Connected Clients:** List each configured client and its trigger (`$cap` in Codex, `/cap` in DeepSeek Harness, Pi, Claude Code, and Antigravity), plus any skipped or `"locked"` items and how to finish them.
3. **Reload / New Chat:** Remind the user that **Codex, Claude Code, and Antigravity require opening a new chat** for newly installed Skills to appear, while **DSH Desktop and Pi** require a one-time restart (or `/reload` in Pi) when `restartRequired` is `true`.
4. **First Prompt to Try:** Give one ready-to-paste starter prompt for their current client—for example `"$cap list my sessions in this project"` (Codex) or `"/cap sessions"` (DSH / Pi / Claude Code / Antigravity).

## Refresh skills and plugins

Run `cap --version`, `cap -v`, or `cap version` to print the local CLI version. Scripts can read the `version` field from `cap --version --json`. These commands work offline.

Other interactive CLI runs check npm for updates in a detached background process, at most once every 24 hours per channel. Stable installations check `latest`; prereleases check `next`. The result is cached under `~/.capsule/update-check/` (or `CAPSULE_HOME`, including the legacy home fallback). A newer cached version is shown on stderr after a successful command; the first check becomes visible on a later invocation. These background checks never delay command completion, and failures are silent. `--json`, redirected/non-TTY streams, `CI`, `CAPSULE_NO_UPDATE_CHECK=1`, and offline mode suppress both requests and notices. Set `CAPSULE_OFFLINE=1` (or npm's `npm_config_offline=true`) for offline use; hosts without an external network interface also skip checks without probing the network.

The upgrade hint follows the running package's installation: global CLI, DSH profile, Pi package, project dependency, or Git checkout. DSH hints specify `agent-capsule@<version>` in **Plugins → Add Plugin** (or `dsh plugin --profile tui add agent-capsule@<version>` for TUI). Keep the exact version: pnpm 11+ can resolve a bare package name or `@latest` to an older release during its 24-hour `minimumReleaseAge` window. Confirm replacement of the old Capsule plugin and review installation-script approvals in DSH. Pi hints use `pi install npm:agent-capsule@<version>` (`-l` for project packages), replacing the existing entry while preserving its resource filters, followed by `/reload`. Plugin packages linked to a CLI or checkout are updated at that source.

After the first setup, a global npm upgrade refreshes the Codex, Claude Code and Antigravity skills and command aliases managed by that CLI. A linked checkout does the same at the end of `bun run build` and `bun run build:cli`, even if the package version stays the same. Open a new chat to load the changes.

Capsule checks that the launcher still points to this installation and each file still matches its last installed copy. It skips edited, deleted and redirected files. Installing Capsule as a project dependency leaves skills alone. Set `CAPSULE_AUTO_REFRESH_SKILLS=0` during an upgrade or build to skip automatic refresh.

If npm skips installation scripts, you change the CLI location, or `cap doctor` reports a stale skill, run `cap setup --skills` for Codex, Claude Code and detected Antigravity installations. Use `cap setup --antigravity` to configure only Antigravity. Use the same profile settings as the original setup. Setup reports conflicts with manual edits.

The setup step built into `cap update` updates older enabled DSH and Pi plugins. Run `cap setup` separately if you installed the CLI with npm by hand. Setup compares the installed package version with the CLI. Desktop requests that exact version through its bundled CLI. Web and Pi use the local CLI package. An upgrade returns `installed` with both versions in `reason`. Current and newer compatible plugins return `already-installed`. Disabled plugins stay disabled. If Desktop reports `locked`, quit Desktop fully and rerun `cap setup --dsh-desktop`. Never remove a profile lock by hand.

## Test a local checkout

Working from a git clone of this repository (with Bun, npm, and Git installed)? Point your local CLI, DSH Desktop, Pi, and chat Skills straight at the checkout:

```sh
bun run dev:install
```

If a recent `git pull` added dependencies, `dev:install` installs the locked packages first (requiring a warm Bun cache or registry access on the first run), rebuilds missing CLI or integration entry points, links the CLI globally, connects DSH Desktop, Pi, Codex, Claude Code and detected Antigravity installations to this checkout while respecting disabled plugins, and prints the active commit plus bundle digests. Keep the repository at that path while it’s linked; if you edit TypeScript sources under `src/` or `integrations/`, rebuild `lib/` against the pinned upstream runtimes before rerunning `dev:install`.

When switching DSH Desktop over from an npm-installed plugin for the first time, quit Desktop with **Cmd+Q** beforehand (locked profiles exit with code `2` so you can safely retry). After switching, reopen DSH Desktop to reload its JavaScript, and run `/reload` inside Pi.
