# Using Agent Capsule

[Quickstart](../README.md) · [简体中文](USAGE.zh-CN.md)

## Set up a client

Install Capsule where your client runs. A standalone plugin can handle chat commands without adding `cap` to your terminal. See [installation and updates](../INSTALL.md) for details.

| Client | After installation |
| --- | --- |
| Codex | Start a new chat and ask “$cap, save this conversation to my Desktop.” |
| Claude Code | Open a new chat and use `/cap`. A [native plugin](../integrations/claude/README.md) is also available. |
| DeepSeek Harness | [Enable the Desktop or Web plugin](../integrations/dsh/README.md) and try `/cap sessions`. If terminal setup reports `locked`, quit Desktop and run `cap setup --dsh-profile desktop`. |
| Pi | Restart or run `/reload`. For Pi alone, use `pi install npm:agent-capsule`. |
| Antigravity | Run `cap setup --antigravity` or load the [plugin](../integrations/antigravity/README.md). Use `/cap` in a new chat. [Export a session or attach rules, skills and an excerpt](reports/antigravity-migration.md). Attaching creates no native chat. |

For the global CLI on macOS, Linux or WSL2, check for updates with `cap update --check` and confirm with `cap update`. Rerun `cap setup` after a manual upgrade. If npm times out, try `npm install -g agent-capsule@latest --registry=https://registry.npmmirror.com`, then `cap setup && cap doctor`.

**Preview and source builds.** With `1.3.1-dev.2` or the `next/1.4` source, [Pi Roam](../integrations/pi-roam/README.md) transfers text only. [T3 Code](session-formats/t3code.md#receive-in-t3-code) receives sessions through Codex or Claude Code. Check `cap move --help` for the targets in your build.

## Try a sample

**Only have Codex, or no previous chats?** Download the [paper review sample](samples/systems-paper-reviewer.capsule). From the download folder, check its contents and load it into a new project.

```sh
cap inspect ./systems-paper-reviewer.capsule
cap load ./systems-paper-reviewer.capsule --to codex --into ./review-demo
```

Look for `4 turns` in the inspection summary. Follow the printed resume command to open the review in Codex. [Offline walkthrough without an account](../examples/quickstart/README.md)

## Native Windows

Use PowerShell, npm and Node.js 22.13+ (24 recommended). For chat history in Codex, Claude Code and Antigravity, install the stable release and set up the Skills.

```powershell
npm.cmd install -g agent-capsule@latest
cap.cmd setup --skills
```

To search local chats, run `cap.cmd recall --local` and then `cap.cmd history "cache"`. Collection stores private messages in plain text.

**Session transfers.** Check for `--into` in `cap.cmd load --help`. If it is missing, [build this branch](README.md#build-from-source) and [install the resulting package](../INSTALL.md#native-windows) before using the commands below. Run `cap.cmd setup` and `cap.cmd doctor` to configure and check detected clients. Use `cap.cmd sessions -a` to browse sessions across projects without collecting history first.

Run the first two commands in the source project. Replace `1` with a completed session's number. Copy the archive privately to the receiver and run the last command from the folder containing it.

```powershell
cap.cmd sessions
cap.cmd save 1 -t handoff -w all -o ..\handoff.capsule
cap.cmd load .\handoff.capsule codex --into .\restored
```

Follow the printed PowerShell command to resume. Transfers require no WSL2 or sandbox setup. Projects that omit generated files can use [optional native sandbox rebuilds](../INSTALL.md#optional-native-windows-rebuild).

## Change computers

1. **Pick a session.** Run `cap sessions --all` across projects or `cap sessions --dir ./subproject` for a specific folder. Use a number from the latest list. A skipped row cannot be selected.
2. **Keep a private copy.** Run `cap save 1 -w all -t handoff -o ../handoff.capsule` to save the first session and eligible project files outside the project. Omit `-w all` for a [Git delta at a repository root](WORKSPACE-POLICY.md#saving-and-restoring-a-git-delta) or just the files used by the session elsewhere. Git deltas need the matching base commit. Back up edits before restoring, especially with `--here`.
3. Install Capsule on the receiving computer and transfer `handoff.capsule` privately. From the folder containing the file, run `cap load ./handoff.capsule --to codex --into ./project-copy`. Follow the printed command to resume. The `-w all` example includes uncommitted edits and omits `.git`.

### Other ways to save and open a session

- **Leave files and skills behind.** Use `cap save 1 -w none -s none -o ../chat.capsule`. The conversation can still contain private tool results. To pass on selected exchanges, follow the [sharing guide](WORKFLOW-SHARING.md).
- **Attach to an existing project.** Only load trusted files. Check `cap inspect ./team.capsule` first. In the destination project, `cap load ./team.capsule --attach . --to pi` stops on file conflicts by default.
- **Open a file in chat.** In `1.3.1-dev.2` and `next/1.4`, type `/cap load `, select the file with **+ → File** in DSH Desktop or `@` completion in Pi, then add `--into ./team-copy` for a new folder.

## Share a solution

Check the session number with `cap sessions`. This example keeps only the first exchange from session 1 and omits project files, rules and skills.

```sh
cap save 1 --share --turns 1 -w none -s none -o ../lesson.capsule
cap audit ../lesson.capsule
```

Before sending the file, read the selected messages for pasted secrets, code and private paths, even if the audit passes. [Share more turns or include skills](WORKFLOW-SHARING.md)

## Search across computers

`cap recall --local` reads unarchived chats from Codex, Claude Code, DSH, Pi and Antigravity on this computer. Search your own messages with `cap history "cache" --role user`, then read a result with `cap history --session SESSION_ID`, substituting the ID shown. Offline sources may have stale results.

**Without SSH**, run `cap recall export -o chats.hcapsule` in a private folder. On next/1.4 the default export includes local native chats and indexed ChatGPT and Gemini conversations. Wait for browser collection to finish before exporting. Transfer the unencrypted file securely, then run `cap recall import chats.hcapsule` on the other computer. Imported history is searchable and stays out of client sidebars.

**Over SSH**, replace `workstation` with a trusted SSH alias. Use `cap recall --host workstation` to include that machine alongside this one. To transfer the saved `handoff` image instead, run `cap push handoff --to workstation` and, on the other computer, `cap pull handoff --from workstation`.

- In **1.3.0**, plain `cap recall` tries all explicit SSH aliases. Use `--local` to stay on this machine.
- In **1.3.1-dev.2 and next/1.4**, interactive `cap recall` offers a host picker. `cap recall --list-hosts` lists aliases without connecting. Selecting a host for recall, push or pull can [install a private runtime, install or upgrade Capsule and run setup](REGISTRY-PROTOCOL-V1.md#serverless-ssh-transport). Newer remote versions are kept. Check the last local scan with `cap history --status`.

## Import web chats

On next/1.4, choose sites in `cap recall` or import the official ZIP with `cap recall import "export.zip"`. Use `cap recall export --harness chatgpt,gemini -o web.hcapsule` to export only indexed web chats.

After choosing a ZIP source, press O to open [ChatGPT Data Controls](https://chatgpt.com/#settings/DataControls) or [Google Takeout](https://takeout.google.com/). Sign in and confirm the export on the site. For Gemini, select My Activity → Gemini Apps. Capsule suggests ZIPs by name in Downloads and reads only the file you choose. Press R to refresh or Enter to skip and import later. If Chrome runs on Windows and your terminal is remote, run Capsule on Windows or transfer the file privately to the computer where you want to search.

For extracted files, run the command in their folder.

- [ChatGPT](https://help.openai.com/en/articles/7260999-how-do-i-export-my-chatgpt-history-and-data) · `cap recall import conversations.json` follows the active branch. For numbered files, pass their folder.
- [Gemini via Google Takeout](https://support.google.com/gemini/answer/16920332?hl=en) · `cap recall import MyActivity.json` reads recognizable prompts only. In `1.3.1-dev.2` and `next/1.4`, `cap recall import MyActivity.html` can also preserve individual replies.

Those preview and source builds include a Chrome extension. Run `cap setup --browser` for loading instructions. Import a saved preview with `cap recall import chat.capchat` or pair on the same computer with `cap recall --web`. Check the preview before importing. It contains only visible text and may miss earlier messages or dates.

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

## Watch the workflows

These recordings use older commands. Use the examples above when following along.

[Switch clients](assets/demos/demo-hero-relay-compact.svg) · [Sync changes](assets/demos/demo-hot-sync-compact.svg) · [Share a review](assets/demos/demo-mentor-capsule-compact.svg)
