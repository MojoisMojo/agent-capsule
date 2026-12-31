# Using Agent Capsule

[Quick start](../README.md#quick-start) · [简体中文](USAGE.zh-CN.md)

## Set up a client

### In Agent

Choose a [stable or preview installation prompt](../README.md#install-and-update). Stable is the default. For native Windows transfers, office app history or bulk web collection, choose 1.4 or later.

Approve access when prompted, then try one of these requests.

| Client | What to ask |
| --- | --- |
| Codex | “Use cap to list recent chats in this project.” |
| [Claude Code](../integrations/claude/README.md) | “Use cap to find the Codex chat where we discussed login timeouts.” |
| [DeepSeek Harness](../integrations/dsh/README.md) | Enable the Desktop or Web plugin, then ask “Use cap to collect chats on this computer.” |
| Pi | Use `/reload` or restart if prompted, then ask “Use cap to save this chat to my Desktop.” |
| [Antigravity](../integrations/antigravity/README.md) | “Use cap to move this chat to Codex.” Antigravity can [receive project context](reports/antigravity-migration.md) without creating a native chat. |

No past conversations yet? [Try a sample](#try-a-sample). To check for updates, ask “Is there a newer version of cap?”

### Other agents

Any agent that can run cap locally can [collect and search chats](#find-past-chats) or write a year-end letter in the current conversation. Reading or restoring that app’s own sessions requires [native support](MIGRATION-MATRIX.md).

If your client supports skills, ask your agent to install the [generic skill folder](../skills/agent-capsule). To import it yourself, keep [SKILL.md](../skills/agent-capsule/SKILL.md) and [recall/README.md](../skills/agent-capsule/recall/README.md) together under `agent-capsule/`. Use your client’s import tool or its documented skills directory. For a single-file importer, choose `SKILL.md`. To upgrade, use the same installer and location as before. Keep any custom files.

Reload if needed. In a new conversation, check that the client lists `agent-capsule`.

If your client cannot load skills, the agent saves both files in `~/.config/agents/skills/agent-capsule/` by default. For a project-only install, it uses `.agents/skills/agent-capsule/` at the project root instead. In a new conversation, you can ask the agent to read `SKILL.md` from that folder.

To verify command access, ask “Which version of Agent Capsule is installed on this computer?”

### In a terminal

On [native Windows](#native-windows), use the PowerShell steps below. On macOS, Linux or WSL, the [install command](../README.md#install-and-update) installs the CLI, configures detected clients with `cap setup` and checks them with `cap doctor`. If DSH reports `locked`, quit Desktop and run `cap setup --dsh-profile desktop`. For Pi alone, use `pi install npm:agent-capsule`. For Antigravity alone, use `cap setup --antigravity`.

Check your current channel with `cap update --check` and confirm with `cap update`. Rerun `cap setup` after a manual upgrade. If npm times out, add `--registry=https://registry.npmmirror.com` to the `npm install` step before the first `&&` and try again. [Installation and update details](../INSTALL.md)

For [Pi Roam](../integrations/pi-roam/README.md), run `cap setup --pi-roam` on the working machine. The panel transfers text. To ask about history, enable **Home folder skills** and mention `@cap`. If your version only installs the panel, follow [Other agents](#other-agents).

[T3 Code](session-formats/t3code.md#receive-in-t3-code) receives sessions through Codex or Claude Code. See `cap move --help` for available targets.

## Find past chats

**In Agent**, ask “Use cap to collect chats on this computer.” The reply lists the clients, conversations and local office accounts included. Then try a follow-up.

- “Why did we choose that caching strategy? Show me the original discussion.”
- “How many chats were active in March? Group their titles by topic.”
- “Have we seen this timeout in another project? How did we fix it?”
- “Walk me through the changes to sign-in over the last two weeks. What’s still undecided?”
- “Find last week’s debugging session about retries. I’d like to pick up where I left off in that project.”

**In a terminal**, collect local chats, search your own messages and replace `SESSION_ID` with an ID from the results to read the conversation.

```sh
cap recall --local
cap history "cache" --role user
cap history --session SESSION_ID
```

**Browse by month** · `cap history --since 2026-03-01 --until 2026-04-01` lists chats with messages in March (UTC). It excludes April 1 and undated messages. Each result shows the chat title when available and a preview from March. With `--json`, pass `nextOffset` as `--offset` until it returns `null`. Count the items across all pages to get the number of chats. Each item's `count` is the number of messages that month.

**What’s included** · Capsule checks Codex, Claude Code, Pi, DSH, Antigravity, Qoder Desktop and CLI, WorkBuddy, QwenWork and DuMate Personal on this computer. It skips missing apps and includes all local office accounts by default. On a desktop, the result includes a [web collection link](#import-web-chats) valid for five minutes. The link selects ChatGPT, Gemini and Doubao by default. Your browser stays closed until you choose to use it.

### Office chats

**In Agent**, narrow the request to “Use cap to collect just my Codex and WorkBuddy chats.” To include only one office account, ask your agent to help you select its short ID.

**In a terminal**, mix clients with `cap recall --local --harness codex,workbuddy`. For one account, replace `ID` in `cap recall --local --harness workbuddy --profile ID` with its 12-character ID from the JSON result. Use `cap recall import chat.json --harness doubao` for Doubao files. [Accounts and file formats (Chinese)](OFFICE-RECAP.md)

## Try a sample

Download the [paper review sample](samples/systems-paper-reviewer.capsule) to try importing a conversation.

**In Agent**, give your agent the file location and ask “Use cap to inspect this sample. How many turns does it contain?” Once you see four turns, try “Import it into a new Codex project and tell me where to open it.”

**In a terminal** with the Codex CLI installed, run these commands from the download folder.

```sh
cap inspect ./systems-paper-reviewer.capsule
cap load ./systems-paper-reviewer.capsule --to codex --into ./review-demo
```

Look for `4 turns` in the inspection summary. Follow the printed resume command to open the review in Codex. [Offline walkthrough without an account](../examples/quickstart/README.md)

## Native Windows

**In Agent**, choose a [release](../README.md#install-and-update). For native transfers, choose a 1.4 release or later. Earlier releases support chat history on Windows and transfers in WSL2.

**In a terminal**, use PowerShell, Node.js 22.13+ (24 recommended) and npm. Use `@latest` for stable or replace it with `@next` for the preview.

```powershell
npm.cmd install -g agent-capsule@latest
cap.cmd setup
cap.cmd --version
```

To collect and search local chats, run these commands.

```powershell
cap.cmd recall --local
cap.cmd history "cache"
```

**Transfers (1.4+)** · Check the clients with `cap.cmd doctor`. Run the first two commands in the source project. Replace `1` with a completed session's number. Copy the archive privately to the receiver and run the last command from the folder containing it.

```powershell
cap.cmd sessions
cap.cmd save 1 -t handoff -w all -o ..\handoff.capsule
cap.cmd load .\handoff.capsule codex --into .\restored
```

Follow the printed PowerShell command to resume. Projects that omit generated files can use [optional native sandbox rebuilds](../INSTALL.md#optional-native-windows-rebuild).

## Change computers

**In Agent**, ask “Use cap to pack this conversation and the project files outside the project folder.” Transfer the file privately. Give the agent on the other computer its location and ask “Restore this capsule to a new folder so I can continue in Codex.”

To open an archive, select it with **+ → File** in DSH Desktop or `@` completion in Pi and ask “Restore this capsule to a new folder.”

**In a terminal**, follow these steps.

1. **Pick a session.** Run `cap sessions --all` across projects or `cap sessions --dir ./subproject` for a specific folder. Use a number from the latest list. A skipped row cannot be selected.
2. **Keep a private copy.** Run `cap save 1 -w all -t handoff -o ../handoff.capsule` to save the first session and eligible project files outside the project. Omit `-w all` for a [Git delta at a repository root](WORKSPACE-POLICY.md#saving-and-restoring-a-git-delta) or just the files used by the session elsewhere. Git deltas need the matching base commit. Back up edits before restoring, especially with `--here`.
3. Install Capsule on the receiving computer and transfer `handoff.capsule` privately. From the folder containing the file, run `cap load ./handoff.capsule --to codex --into ./project-copy`. Follow the printed command to resume. The `-w all` example includes uncommitted edits and omits `.git`.

### Other ways to save and open a session

- **Leave files and skills behind.** Use `cap save 1 -w none -s none -o ../chat.capsule`. The conversation can still contain private tool results. To pass on selected exchanges, follow the [sharing guide](WORKFLOW-SHARING.md).
- **Attach to an existing project.** Only load trusted files. Check `cap inspect ./team.capsule` first. In the destination project, `cap load ./team.capsule --attach . --to pi` stops on file conflicts by default.

## Share a solution

**In Agent**, ask “Use cap to make a text-only capsule of the exchange where we fixed the caching bug. Check it for private details.”

**In a terminal**, check the session number with `cap sessions`. This example keeps only the first exchange from session 1 and omits project files, rules and skills.

```sh
cap save 1 --share --turns 1 -w none -s none -o ../lesson.capsule
cap audit ../lesson.capsule
```

[Share more turns or include skills](WORKFLOW-SHARING.md)

## Search across computers

**In Agent**, ask “Use cap to find our caching discussion on this computer and my workstation.” Pick the workstation when prompted. Without SSH, ask “Pack my chat history so I can search it on another computer.” Transfer the file and tell the other agent “Use cap to import this history archive.”

**In a terminal**, run `cap recall` to select sources or press Enter for this computer. Use `cap recall --list-hosts` to list SSH aliases without connecting or `cap recall --host workstation` to include that machine. SSH scans only supported coding clients on the remote host. Choose hosts where Capsule may [prepare a runtime and install or update itself](REGISTRY-PROTOCOL-V1.md#serverless-ssh-transport). Check the last collection time with `cap history --status`.

Without SSH, run `cap recall export -o chats.hcapsule` on the source computer. This includes exportable local coding and office chats plus indexed web, Doubao and DuMate Enterprise imports. Add `--index` to refresh local history at the same time. Transfer the file and run `cap recall import chats.hcapsule` on the other computer. History archives are searchable. To resume in a client’s sidebar, [transfer the session](#change-computers).

### Pi and Pi Roam history

Classic Pi uses the last entry saved to disk to select the active branch. Run `cap recall --local --harness pi`, then find the main History ID with `cap history --harness pi`. Default search and annual totals use the active branch.

- List other paths with `cap history --branches MAIN_ID` or search just those paths with `cap history "phrase" --branches MAIN_ID`. Use `cap history --session BRANCH_ID` to read a branch from its shared beginning.
- If the active path has no visible text, find alternatives with `cap history --harness pi --include-internal`. **Pi History stores alternate branches in plaintext and includes them in exports and SSH collection.** Check earlier wording before sharing. [Branches and edits](session-formats/pi.md#offline-history)

Select Pi Roam explicitly with `cap recall --local --harness pi-roam`. To collect it alongside other local coding or office clients, list them in one command, such as `cap recall --local --harness pi,pi-roam,codex --json`. Give the receipt's `directory` to the Recap skill as an existing snapshot. Each scan replaces `manifest.json`, so separate scans do not combine their lists.

Choose a named instance with `CAPSULE_PI_ROAM_INSTANCE`. The read-only scan saves visible user and assistant text since the latest reset to plaintext Capsule History, including turns before compaction. Edits and omissions still apply. Search with `cap history --harness pi-roam` and find other verified paths with `cap history --branches MAIN_ID`. **Shared sessions may include several people. Offline history cannot verify which messages are yours.** Check the source before using those messages in a personal review.

Default scans, `--harness all`, SSH and History exports skip Roam. Native handoff sends only active text and any current context summary. Earlier turns recovered by History and alternate paths stay local. Refreshing retires obsolete search entries, though older plaintext files may remain on disk. [Coverage and limits](session-formats/pi-roam.md#local-history)

## Import web chats

**In Agent**, open the link in your local collection result or ask “Use cap to collect my ChatGPT, Gemini and Doubao web chats.” Signed in only through Safari on your Mac? Try “Use Safari to collect just my Gemini chats from the past year.” Already have an official ZIP? Give your agent the file location and ask it to import the archive directly.

**DeepSeek Web**

1. Open [DeepSeek](https://chat.deepseek.com/), click your avatar at the bottom left and choose **System Settings** → **Data Management**.
2. Under **Export all conversations**, click **Export**. Wait for the button to change to **Download**, then click it to save the ZIP. If **Download** is already available, click it directly.
3. Return to this chat and ask “Import my DeepSeek web ZIP and continue the review.” Give the agent the local path or attach the original ZIP. Prefer a local path for private data. You can also continue now and add the ZIP later.

In a terminal, run `cap recall import "deepseek.zip" --harness deepseek` with your file path. For extracted exports, import the `chat_sessions` folder or the older `conversations.json` directly. Search with `cap history --harness deepseek` for web chats or `--harness dsh` for the local DeepSeek Harness.

**In a terminal**, run `cap recall --harness chatgpt,gemini,doubao-web` to open the browser or `cap recall` to pick sites and a date range. For a ZIP, run `cap recall import "export.zip"` in your downloads folder using the actual filename. Leave it zipped.

### Collect from your browser

| What to collect | Command |
| --- | --- |
| ChatGPT, Gemini and Doubao with the browser extension | `cap recall --harness chatgpt,gemini,doubao-web` |
| Doubao web with the browser extension (preview) | `cap recall --harness doubao-web` |
| Only ChatGPT from the past year with the extension | `cap recall --harness chatgpt --web-range year` |
| ChatGPT and Gemini in Safari on a Mac | `cap recall --safari` |
| Only Gemini from the past year in Safari | `cap recall --safari --harness gemini --web-range year` |

Both methods support `--web-range`. The default, `since`, collects all visible sidebar chats on the first run and saves new or changed chats on later runs. Use `year` for dated messages from the past 12 months or `all` to reread all visible chats. Safari and the extension track progress separately and write to the same local History.

The extension, the default source selection and `cap recall --harness all` include ChatGPT, Gemini and Doubao. To collect only **Doubao web**, select just `doubao-web`. Use `doubao` for Doubao Work and CLI files.

After collection, search with `cap history --harness doubao-web`.

#### Chrome, Chromium, Edge and Brave

When you select a site, Cap prefers your default browser if it is one of these four. Otherwise it looks for a compatible browser on this computer. If you open the link in Firefox or Safari, choose **Copy this link** and paste it into a supported browser on the same computer within five minutes.

For the first installation, keep the guide open and follow these steps.

1. Click **Copy extensions address**. Paste it into the browser address bar in a new tab and press Enter.
2. On the extensions page, turn on **Developer mode**.
3. Return to the guide and choose one installation method.
   - **Drag the folder**. Click **Show folder** and drag the entire `extension` folder from the file manager onto the extensions page. On macOS, Finder highlights it inside a hidden directory. If dragging doesn’t work, use the next method.
   - **Copy the path**. Click **Copy folder path**. Return to the extensions page and click **Load unpacked**. Paste the path into the folder picker that opens.
     - On Windows, paste into the picker’s address bar, press Enter and click **Select Folder**.
     - On macOS, press Cmd + Shift + G, paste the path, press Return and confirm the `extension` folder.
     - On Linux desktops, press Ctrl + L, paste the path, press Enter and confirm the `extension` folder.

If you opened the link from a local collection, return to the guide, choose the websites and click **Start collection**. If you named the sites in a command, the guide continues automatically after installation. Allow access to the selected sites and sign in if prompted. Leave the collection page and work window open until you see the result.

For an official ZIP, skip the extension. Choose a site under **Import an official ZIP** and follow its export steps. Return to your chat and give the ZIP to your agent. Send the local file path if the agent is on this computer, or attach the original ZIP without unzipping it.

The extension saves batches to History in the background. If History is busy or a receipt is missing, it continues reading other chats and retries automatically. If Cap identifies an invalid chat, the others can still be saved. When a site requests a pause, the extension works on other sites first. If more than 15 seconds remain when it returns, the page shows when you can resume.

**If any imports are unconfirmed**, save the `.capchat` files before closing the page. Keep them private because they contain unencrypted chats. Collect chats marked “Invalid chat format” again. For troubleshooting, share only the log, which contains counts, versions and status information.

- **In Agent**, tell your local agent where you saved the files and ask it to import them into History, keeping changed versions.
- **In a terminal**, open your downloads folder and run `cap recall import "capsule-chats-1.capchat" --on-conflict keep-both` with the actual filename. Cap skips identical records.

#### Safari on a Mac

Specify `--safari` even when Safari is your default browser. No extension is needed. Run the command on the Mac itself. Collect native clients and SSH sources separately.

1. In Safari → Settings → Advanced, turn on **Show features for web developers**. Choose **Develop → Allow JavaScript from Apple Events**. Safari remembers this setting until you turn it off.
2. When macOS asks, allow the app running the command to control Safari. If you previously declined, open **System Settings → Privacy & Security → Automation**. This gives the app control over web pages. Only grant access to trusted apps.
3. Keep the terminal and the new Safari window open. Sign in or complete verification there if prompted. Wait for the results in the terminal. If the command stops with a permission error, grant the missing permission and rerun the same command.

#### Check results and transfer chats

Browser collection keeps visible sidebar titles from ChatGPT, Gemini and Doubao. Official ChatGPT exports can also supply titles. Gemini Takeout records individual activities without the original conversation names. To fill in missing titles on older imports, collect those chats again with the updated extension or Safari.

Run `cap history --status` to check message counts and date coverage for each site. Once collection finishes, run `cap recall export --harness chatgpt,gemini -o web.hcapsule` to export both sites, including previously saved chats. Transfer the unencrypted file privately.

SSH and headless servers receive no link. Collect web chats once on your main desktop and import a ZIP or `.hcapsule` on the server if needed.

Capsule retries a rate-limited site up to twice. If chats remain unread, repeat the same selection after the indicated time or use an official ZIP.

### Import an official ZIP

Download your archive from [ChatGPT Data Controls](https://chatgpt.com/#settings/DataControls) or [Google Takeout](https://takeout.google.com/) (My Activity → Gemini Apps) and import it as described above. Undated messages are searchable but excluded from yearly counts.

For extracted files, use `cap recall import conversations.json` (pass the folder for ChatGPT exports split across files), `cap recall import MyActivity.html` (Gemini exchanges) or `cap recall import MyActivity.json` (prompts only). Use `cap recall import chat.capchat` for saved browser previews.

## Privacy and sharing

Local history and `.hcapsule` exports are unencrypted. Transfer files privately and restore only trusted capsules. Even after an audit, review messages and tool results for secrets, code and personal paths before sharing.

## Watch the workflows

These recordings use older commands. Use the examples above when following along.

[Switch clients](assets/demos/demo-hero-relay-compact.svg) · [Sync changes](assets/demos/demo-hot-sync-compact.svg) · [Share a review](assets/demos/demo-mentor-capsule-compact.svg)
