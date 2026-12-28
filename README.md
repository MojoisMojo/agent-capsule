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

**Agent Capsule** saves a conversation together with selected files, tool history and skills in a portable `.capsule` file. Switch machines or clients, or hand the work to a teammate who can see what you tried and why you chose the current approach.

| Goal | Start here |
| --- | --- |
| Continue coding in another client | Run `cap sessions` in your project, then `cap move 1 --to codex` to hand off the first session |
| Take your progress to another computer | Run `cap save 1 -t paper -o paper.capsule`. Transfer the file, then open it with `cap load paper.capsule --to pi --into ./paper-copy` |
| Find a decision from last month | Collect local chats with `cap recall --local`, then search with `cap history "cache"` |

## Installation

Use macOS or Linux for all workflows. Native Windows supports chat history in Codex, Claude Code and Antigravity with Node.js 22.13 or newer (24 recommended). In PowerShell, run `cap.cmd sessions -a` to browse local sessions without collecting them first. Use WSL2 for interactive selection, migration, other workflows and the Pi and DSH plugins.

### Option 1: Ask your Agent to install it (Recommended)

Paste this prompt into **DeepSeek Harness**, **Codex**, **Claude Code**, **Pi**, or **Antigravity**:

> Follow `https://raw.githubusercontent.com/agentcapsule/agent-capsule/main/INSTALL.md` to set up Agent Capsule. If it’s already installed, check for updates and ask me before upgrading. Otherwise, install it. Then tell me which clients are ready and what to try in a new chat.

Your agent checks the existing installation first. On native Windows, it uses PowerShell to configure history Skills. In DSH Desktop or Web, agents with access to the plugin manager can install the plugin in chat or update it after you confirm. If DSH requires removing the old version first, the agent asks before replacing it.

<details>
<summary>Option 2 · Terminal install, registry fallback and individual clients</summary>

On macOS, Linux or WSL2, use Node.js 22+ with npm. We recommend Node 24.

```sh
npm install -g agent-capsule && cap setup && cap doctor
```

If the npm registry times out, try `npm install -g agent-capsule --registry=https://registry.npmmirror.com`, then run `cap setup && cap doctor`. On native Windows, run `npm.cmd install -g agent-capsule` and `cap.cmd setup --skills` in PowerShell.

| Client | Getting started |
| --- | --- |
| Codex | Open a new chat and use `$cap` or say “Use cap to save this conversation to my Desktop.” |
| Claude Code | Start a new chat and use `/cap`, or install the [native plugin](integrations/claude/README.md) |
| DeepSeek Harness | On Desktop or Web, enter `agent-capsule@VERSION` under **Plugins → Add Plugin**. Get the version with `npm view agent-capsule@latest version`. If Desktop reports `locked`, quit it and run `cap setup --dsh-desktop` |
| Pi | Restart or run `/reload`. To install for Pi alone, run `pi install npm:agent-capsule` |
| Antigravity | Run `cap setup --antigravity` or load the [plugin bundle](integrations/antigravity/README.md). Use `/cap` in a new chat |

For the global CLI, run `cap update --check` to check for updates or `cap update` to confirm one. After a manual upgrade, rerun `cap setup`. [Installation and troubleshooting](INSTALL.md)

</details>

## Pick up where you left off

In your project, list recent sessions and hand the latest completed one to DeepSeek Harness (DSH).

<!-- quickstart:begin -->
```sh
cap sessions
cap move --to dsh
```
<!-- quickstart:end -->

Follow the receipt to open the new conversation in the receiving client. If it says `queued`, open DSH with the plugin enabled and wait for registration. In Codex you can also say “$cap move yesterday’s conversation about caching to DSH.”

| Goal | What to do |
| --- | --- |
| Try Capsule with one client | Download the [paper reviewer sample](docs/samples/systems-paper-reviewer.capsule). In an empty folder run `cap load systems-paper-reviewer.capsule --to codex --attach .` with the downloaded file’s path |
| Pick a chat from another project | Search all projects with `cap sessions --all` or specify a folder with `cap sessions --dir ./subproject`. Use the row number from the latest list |
| Back up a project offline | `cap save 1 -w all -t backup -o backup.capsule` includes eligible files and excludes `.git` |
| Take just the conversation | Use `cap save 1 -w none -s none -o chat.capsule` without extra includes |
| Attach to an existing project | Review `cap inspect team.capsule`, then run `cap load team.capsule --attach . --to pi`. File conflicts stop the operation by default |
| Open a file in chat | Type `/cap load `, pick the archive with **+ → File** in DSH Desktop or `@` completion in Pi, then add `--into ./team-copy` for a new folder |
| Sync an image over SSH | Run `cap push paper --to workstation`. From another computer use `cap pull paper --from workstation` |

**Back up local edits first.** At a Git root, default captures include unpushed commits, staged and unstaged edits, and eligible untracked files. Restoring them requires the matching base commit. Using `--here` can apply Git changes. In subdirectories and outside Git, the default is to capture files used by the session. [Workspace policy](docs/WORKSPACE-POLICY.md)

**Client support.** Codex, Claude Code, DSH and Pi support transfers in both directions. [Antigravity](docs/reports/antigravity-migration.md) can export a session or attach rules, skills and a context excerpt to a project. Preview builds with Pi Roam support install its text import plugin through the `--pi-roam` setup option. T3 Code receives native Codex or Claude sessions. Check your installed version with `cap --help` and see the [session formats](docs/session-formats/README.md).

[Measured routes](docs/MIGRATION-MATRIX.md) · [More samples](docs/index.html#starters) · [Offline walkthrough](examples/quickstart/README.md)

## Collect and search your chats

Ask “Use cap to find out why we dropped the first design last month.” In Pi or DSH you can also type `/cap history "cache"`. The history library supports search. To resume a chat, follow the handoff steps above.

| Goal | What to do |
| --- | --- |
| Check local collection time and web coverage | `cap history --status` shows observed web dates and undated message counts |
| Collect local, SSH and web history | Run `cap recall` and toggle sources with Tab. Press Enter with none selected for all available clients and browser sites. Use `cap recall --host workstation` for a named host. `cap recall --list-hosts` lists aliases without connecting |
| Read your messages in context | Search with `cap history "cache" --role user`, then open the result with `cap history --session SESSION_ID` |
| Transfer without SSH | Run `cap recall export` on the source machine. Transfer the file securely and run `cap recall import chats.hcapsule` with its actual name |
| Import a web export | Drop the original ZIP at the prompt or run `cap recall import "export.zip"` with its actual name. In Pi or DSH, select the file with `/cap recall import @export.zip` |

After choosing a ZIP source, press O to open [ChatGPT Data Controls](https://chatgpt.com/#settings/DataControls) or [Google Takeout](https://takeout.google.com/). Sign in and confirm the export on the site. For Gemini, select My Activity → Gemini Apps. Capsule suggests ZIPs by name in Downloads and reads only the file you choose. Press R to refresh or Enter to skip and import later. If Chrome runs on Windows and your terminal is remote, run Capsule on Windows or transfer the file privately to the computer where you want to search.

ChatGPT imports follow the displayed branch. Gemini activity HTML can preserve recognizable single turns. JSON supplies prompts only. Observed dates do not guarantee continuous coverage.

Local collection covers unarchived chats in Codex, Claude Code, DSH, Pi and Antigravity. Visible messages are stored in plain text, usually under `~/.capsule/history/`. A compressed `.hcapsule` is unencrypted. It includes local native chats and ChatGPT and Gemini already stored in History. Wait for browser imports to finish. Use `cap recall export --harness chatgpt,gemini -o web.hcapsule` for just the two sites. On the other device, use this version or newer to run `cap recall import web.hcapsule`, then check dates with `cap history --status`. Check collection times for offline sources.

Once you select an SSH host, `recall`, `push` and `pull` prepare a private runtime if needed. If Capsule is missing or older, they install the local version and run setup. They leave newer remote versions in place. [SSH setup and recovery](docs/REGISTRY-PROTOCOL-V1.md#serverless-ssh-transport)

### Choose harnesses and import browser chats

1. Run `cap recall` on a desktop. Toggle sources with Tab and press Enter to start. The default `all` covers Codex, Claude Code, Pi, DSH, Antigravity, ChatGPT (Web) and Gemini (Web). SSH hosts and ZIP files require separate selection. Run `cap recall --harness codex,chatgpt` to pick clients directly, or `cap recall --harness all` for all seven. A browser-only selection skips native scans. When both are selected, the terminal shows the current client, chat count and elapsed time. The browser opens after the scan releases History. Press Esc or Ctrl+C to cancel the scan. Run `cap recall --harness chatgpt,gemini` to start just the browser immediately. Previously indexed clients stay searchable.
2. For browser sites Cap starts a temporary local receiver in the background and opens your browser. On first use, keep the setup page open. Copy the extensions address to a new tab and enable Developer mode. In Chrome use Show folder and drag the folder named `extension` onto the extensions page. In Edge or Brave, or if dragging fails, choose Load unpacked and use the folder path shown. Setup continues automatically. Grant site access and sign in if needed. Later runs start immediately with existing permissions. If your default browser is incompatible, open the temporary link in a supported browser on the same computer.
3. Keep the collection tab and work window open without minimizing. For ChatGPT, Capsule tries the sidebar link in the work window first. If the site asks for verification, complete it in that window. Capsule waits up to three minutes and resumes automatically. If you already have a signed-in ChatGPT tab, you can instead leave just that ChatGPT tab open, expand its sidebar and choose **Use open ChatGPT tab** on the collection page. Capsule switches conversations in that tab and leaves it open after collection. The terminal can exit while browser collection continues. The receiver listens on loopback and exits when you finish, stop or time out. Check imports with `cap history --status`. Sites may record visits. Capsule visits up to 2,000 sidebar chats per site and stops that site after three consecutive read failures. Chats with gaps are skipped individually. Capsule opens a collapsed Gemini sidebar in the work window. If a Gemini chat stays in transition, Capsule retries it once from the sidebar. Visible text may lack attachments, earlier messages or dates.

Cap keeps the original snapshots. For the same site and conversation, default search and annual counts include the shared opening messages once when the order, roles and text match. A conversation that grows from 20 to 30 messages counts as 30. Edits and conflicting dates start separate branches. Use `cap history --session SESSION_ID` to inspect a version. Starting web collection or importing web history upgrades the old index. A `.hcapsule` carries the originals so the receiving computer can rebuild the same counts with this version.

If the chat count looks low, choose **Download sidebar log** after collection or run `cap recall diagnose-web` to check both sidebars without opening conversations, writing History or changing checkpoints. This check downloads `capsule-sidebar.json` locally. It contains versions, browser family, counters, window dimensions, elapsed times, scroll and stop states. It omits chat text, titles, URLs and account identifiers.

When the results appear, choose **Save .hcapsule** to package every indexed conversation for the selected websites. Cap saves a private, unencrypted archive in its exports folder and shows the path. The result actions expire after five minutes of inactivity. Choose Done to close the receiver sooner. Use `cap recall export` to include native clients as well.

With a browser source selected, press **Left/Right** in the source picker to change the web range, or **F2** while searching. Press Enter to start. **Since last collection** saves new and changed chats by default. Sites without a full checkpoint start with all visible chats. **Past year** filters by message dates. **Re-read all** opens all visible chats again. This setting affects browser sources only. In the numbered menu, append a space and `since`, `year` or `all` to your selection. An explicit `--web-range` locks the range in the picker.

Run `cap recall --harness chatgpt,gemini --web-range year` to save dated web messages from the past 12 months. The window starts one local calendar year before launch. Day labels use calendar days. Undated and out-of-range messages are counted separately. Existing History stays intact. The result page still packages all local History for the selected sites into a `.hcapsule`. Use `cap recall import` separately for a complete official ZIP.

**If a site asks you to wait**, extension 0.7.7 stops that site on a recognized retry notice or a page returning HTTP 429. Other selected sites continue. When the notice gives a readable retry time, Capsule shows it in local time and skips that site in the same browser profile until then. Run `cap recall` again with the same range once the site allows it. Capsule never clicks Retry.

Direct imports keep confirmed batches and send the remaining completed chats when a site pauses. If a receipt is missing, save the offered `.capchat` and use `cap recall import` later. You can still export local History as a `.hcapsule`. Incremental and past-year runs use confirmed partial progress. Failed or unconfirmed reads remain eligible for retry. Standalone downloads only record a completed site after you confirm the files were saved.

Past year and full collections keep separate checkpoints. Extension 0.7.7 retains complete checkpoints from 0.7.6. For past-year and incremental runs, the extension observes the site's normal sidebar list responses in the temporary work window. It can skip opening a previously saved chat when the update stamp matched the dated conversation and stays unchanged. Otherwise it opens the chat and compares ordered text, roles and dates before saving. Sidebar stamps never supply message dates. Checkpoints store only collection times and hashes. Sites may omit or delay updates. Use `--web-range all` to force a fresh read.

The first run collects visible chats. When a retry supplies missing dates for an otherwise identical browser transcript without conflicting timestamps, the default view and annual counts use the better-dated copy. Both originals remain available by session. A complete run enables saving just new and changed chats next time. If scrolling reveals a gap or hits a limit, Capsule skips automatic import of that chat and keeps the previous full checkpoint for that site. Retry or preview the chat individually. The toolbar also offers Past year, Since last collection, All chats and unencrypted `.capchat` downloads.

Check `cap history --status` for dated and total messages by site. Exact times are normalized to UTC. A message labeled only with a day keeps its calendar date. Undated messages remain searchable outside date filters. The extension checks dates attached to each visible message, including its rendering component. For ChatGPT it matches the visible message ID and role to a send time. In its temporary work tab, the extension observes Gemini’s normal sidebar load for the selected conversation. It keeps the activity time only for matching turn IDs. It makes no additional API call and does not read login requests. The page may omit these times, especially on direct navigation or cached chats. It never uses the collection time or sidebar order. If dates are missing, the results page accepts an official ZIP for five minutes (up to 256 MiB). Choosing a file imports all supported chats for that service locally. For larger or later exports choose the ZIP source in `cap recall`. Capsule can match unique, identical question and answer pairs of at least 32 characters combined on the same service. The browser thread gains the matched dates and default searches count the exchange once. Short, repeated or conflicting exchanges and prompt-only records stay separate. Both originals remain available by source or session. Gemini web history and Takeout use the activity time for the exchange. In JSON, `timeBasis` is `activity` when the response has no separate timestamp. Check page compares counts without storing any chat.

Headless, remote and scripted machine scans default to native clients. Run browser collection on the computer where you are signed in. Standalone Chrome toolbar imports still support `cap setup --browser EXTENSION_ID`, `cap setup --browser disconnect` and one-time pairing with `cap recall --web`.

### A year-end letter from your chats

Use `cap history --status --year 2026` on both devices to compare per-client counts without opening messages. Use `cap history --year 2026 --harness gemini --role user` to find your Gemini prompts for that year. Replace 2026 with the year you want.

Send the [installation prompt](#installation) and follow any reload instructions. Once Capsule is ready, send the message below as written. If Capsule is already installed, start here. The agent offers machine choices and missing dated web sources together, then continues the letter after import or skip. Undated messages are excluded from the year.

<details>
<summary>Show the full “We’ve known each other for a long time” prompt</summary>

> We’ve known each other for a long time. This year you’ve seen many sides of me.
> As the year draws to a close, what would you like to say to me?
> Maybe you’ve noticed something I haven’t seen in myself. Maybe there’s something you’d like to remind me of, push back on, affirm, or finally tell me.
> You don’t have to flatter me, reassure me for the sake of it, or follow a particular structure. Use cap to look beyond our most recent chats and think about who you’ve come to know over the whole year.
> What you write, how you write it and how long it is are up to you.
> I’d like to read a letter that’s truly for me, a letter from 2026.

</details>

## Share a lesson safely

Select the first exchange from the saved `paper` image, leave out project files, rules and skills, then inspect the exported file for risks.

```sh
cap save --from paper --share --turns 1 -w none -s none -o lesson.capsule
cap audit lesson.capsule
```

Read the remaining messages for pasted code, paths and private details before sending. To include examples and skills, see [sharing and conflict handling](docs/WORKFLOW-SHARING.md).

## Three demos

These recordings show the workflows. Some command names have changed since recording, so use the examples above when following along.

<details>
<summary>Continue a rate-limited session in another client</summary>

<img src="docs/assets/readme/en/scene-2-escape.webp" width="920" alt="Yao helps Du move a systems-security discussion from Codex to DeepSeek Harness, where it picks up at his last question">
<img src="docs/assets/demos/demo-hero-relay-compact.svg" alt="Continue a rate-limited session in another client" width="620">
</details>

<details>
<summary>Sync changes between two machines</summary>

<img src="docs/assets/readme/en/scene-1-mobility.webp" width="920" alt="Yao leaves for barbecue as her dataset pipeline resumes on the server and she checks it from her phone">
<img src="docs/assets/demos/demo-hot-sync-compact.svg" alt="Sync changes between two machines" width="620">
</details>

<details>
<summary>Pass a review workflow to a teammate</summary>

<img src="docs/assets/readme/en/scene-3-mentor.webp" width="920" alt="Du shares his original pipeline skill and the conversations that refined it with Zou">
<img src="docs/assets/demos/demo-mentor-capsule-compact.svg" alt="Pass a review workflow to a teammate" width="620">
</details>

## How a capsule carries context

A conversation can branch or go through compaction. Capsule’s intermediate representation (IR) keeps two views. **Native records** support restoration in the original client. The **effective conversation view** follows the selected branch and translates messages and tool results for the receiving client. That client supplies its own tools, model and credentials. Migration makes no model calls. Your usual rates apply when you resume.

[Image format](docs/CAPSULE-IMAGE-V1.md) · [Tool translation](docs/BUILTIN-TOOL-DIALECTS.md) · [Technical documentation](docs/README.md)

<details>
<summary>Build and try a local checkout</summary>

```sh
git clone https://github.com/agentcapsule/agent-capsule.git
cd agent-capsule
bun install --frozen-lockfile
bun run build          # prepares .cache/runtimes/ and writes lib/
bun run check
bun run test:sandbox -- "$(command -v bun)" test "$PWD/test/core.test.ts"
npm pack --ignore-scripts
```

Use Bun 1.4+ with the [pinned runtimes](runtime-pins.json). The package is `agent-capsule-1.3.0.tgz`. To try this checkout, run `bun run dev:install`. See the [release guide](docs/RELEASING.md).

</details>

Before filing an issue, check `cap doctor --report` for private information. Include your OS, client version and reproduction steps. New adapters and fixes are welcome. Use synthetic data for examples and tests.

This independent community project has no affiliation with the client vendors. Code, plugins and original materials are licensed under [MIT](LICENSE). Some benchmark data retains its [Apache-2.0 license](benchmark/context-bench/LICENSE). See [attribution](benchmark/NOTICE.md). Thanks to our testers and the teams behind each client.

<p align="center">
  Scan with WeChat to join the Agent Capsule user group.<br>
  <img src="docs/assets/readme/wechat-group.png" width="240" alt="QR code for the Agent Capsule WeChat group">
</p>
