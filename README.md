<div align="center">
  <img src="docs/assets/logo-mark.svg" width="72" height="72" alt="Agent Capsule logo">
  <h1>Agent Capsule</h1>
  <p>
    <a href="https://www.npmjs.com/package/agent-capsule"><img src="docs/assets/readme/package.svg" alt="agent-capsule on npm"></a>
    <a href="LICENSE"><img src="docs/assets/readme/license.svg" alt="MIT license"></a>
    <a href="docs/MIGRATION-MATRIX.md"><img src="docs/assets/readme/harnesses.svg" alt="Tested transfers for Codex, Claude Code, DSH, Pi and Antigravity"></a>
  </p>
  <p><strong>Switch agents or computers and pick up where you left off.</strong></p>
  <p>Agent Capsule bundles your conversation, tool results and project files into a portable capsule.</p>
  <p>
    <a href="README.zh-CN.md">简体中文</a> · <a href="https://agent-capsule.ai/en/">Website</a> · <a href="docs/USAGE.md">User guide</a> · <a href="docs/README.md">Developer docs</a>
  </p>
</div>

## Why Agent Capsule?

- **[Switch clients](#move-a-session)** with your conversation and tool history intact.
- **[Change computers](#pick-up-on-another-computer)** and take your session, project files and uncommitted changes with you.
- **[Search your chats](#collect-chats)** across clients, SSH hosts and websites from one place.
- **[Share a solution](#share-a-solution)** by sending your workflow and skills or just the exchanges that solved the problem.
- **Convert sessions locally** without making model calls or spending tokens.

<a id="install"></a>

## Install and update

**Requirements** · npm and Node.js 22 or later.

**Option 1 · Ask your agent** · Send this prompt to Codex, Claude Code, DeepSeek Harness (DSH), Pi, Antigravity or [another agent with local command access](docs/USAGE.md#other-agents).

```text
Follow this guide to install or update to the latest stable release of Agent Capsule.
https://raw.githubusercontent.com/agentcapsule/agent-capsule/dev/INSTALL.md
```

<details>
<summary>Install the preview</summary>

```text
Follow this guide to install or update to the latest preview release of Agent Capsule.
https://raw.githubusercontent.com/agentcapsule/agent-capsule/dev/INSTALL.md
```

</details>

**Option 2 · In a terminal**

**Install** · The default is the stable release. For the preview, replace `@latest` with `@next`.

```sh
npm install -g agent-capsule@latest && cap setup && cap doctor
```

<details>
<summary>Install in Windows PowerShell</summary>

```powershell
npm.cmd install -g agent-capsule@latest
cap.cmd setup
```

</details>

**Update** · Run `cap update` for stable releases or `cap update --next` for previews.

## Quick start

<a id="continue-in-another-client"></a>

### Move a session

**Ask your agent** · Open a [client that can receive sessions](docs/MIGRATION-MATRIX.md) and send this request.

```text
Use cap to list my recent sessions so I can pick one to move here.
```

Choose a session, then follow the prompt to open it in your new client.

**In a terminal** · List sessions in your project folder, then move one by number. This example sends session 1 to DSH.

<!-- quickstart:begin -->
```sh
cap sessions
cap move 1 --to dsh
```
<!-- quickstart:end -->

<a id="collect-and-search-chats"></a>

### Collect chats

```text
Use cap to bring the chat history from all my machines onto this computer.
If there are too many, let me choose which ones to include.
```

The first import can take a while if you have a lot of [web chats](docs/USAGE.md#import-web-chats). Then ask your agent to find the original conversation using a phrase you remember.

## More ways to use Capsule

### Pick up on another computer

| Ask your agent | What happens next |
| --- | --- |
| Use cap to pack this chat and my project files so I can switch computers. | You get a `.capsule` file to take to the other computer. |
| Use cap to restore this capsule to a new folder and continue in Codex. | Your agent restores the project and shows you where to open the conversation. |

### Share a solution

```text
Use cap to make a text-only capsule of the exchanges that solved this problem so I can share it with a teammate.
```

Your teammate can follow the troubleshooting steps without receiving your project files. Check the messages for private details before sharing.

### Your year in review

Ask your agent to write you a personal year-end letter.

```text
We’ve known each other for a long time. This year you’ve seen many sides of me.
As the year draws to a close, what would you like to say to me?
Maybe you’ve noticed something I haven’t seen in myself. Maybe there’s something you’d like to remind me of, push back on, affirm, or finally tell me.
You don’t have to flatter me, reassure me for the sake of it, or follow a particular structure. Use cap to look beyond our most recent chats and think about who you’ve come to know over the whole year.
What you write, how you write it and how long it is are up to you.
I’d like to read a letter that’s truly for me, a letter from 2026.
```

For a yearly capsule and a poster to share, try the [Capsule Recap](https://github.com/agentcapsule/recap) skill.

```text
Install the capsule-recap skill from agentcapsule/recap on GitHub and guide me through my 2026 review.
```

## Documentation and development

[User guide](docs/USAGE.md) · [Transfer walkthrough](examples/quickstart/README.md) · [Client compatibility](docs/MIGRATION-MATRIX.md) · [Developer docs](docs/README.md) · [Contributing](CONTRIBUTING.md)

## Community and licensing

[Report an issue](https://github.com/agentcapsule/agent-capsule/issues) or scan the QR code to join our WeChat group.

<p align="center">
  <img src="docs/assets/readme/wechat-group.png" width="240" alt="QR code for the Agent Capsule WeChat group">
</p>

Agent Capsule is an independent community project unaffiliated with the client vendors. [MIT license](LICENSE) · [Benchmark data license](benchmark/context-bench/LICENSE) · [Attribution](benchmark/NOTICE.md)

## Contributors

Thank you to everyone who develops and tests Agent Capsule or designs the [website](https://github.com/agentcapsule/capsule-landing).

[![Agent Capsule contributors](https://contributors-img.web.app/image?repo=agentcapsule/agent-capsule&max=105&columns=15)](https://github.com/agentcapsule/agent-capsule/graphs/contributors)

### [Capsule Recap](https://github.com/agentcapsule/recap) contributors

[![Capsule Recap contributors](https://contributors-img.web.app/image?repo=agentcapsule/recap&max=105&columns=15)](https://github.com/agentcapsule/recap/graphs/contributors)
