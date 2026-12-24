# Capsule for Claude Code

Save, hand off, or attach coding sessions across Claude Code, Codex, DeepSeek Harness, Pi, and Antigravity—or collect and search past conversations across projects and machines.

Install Agent Capsule natively inside Claude Code from this repository marketplace:

```text
/plugin marketplace add agentcapsule/agent-capsule
/plugin install agent-capsule@agent-capsule
```

Or install the CLI globally via `npm install -g agent-capsule` and wire up every detected client at once with `cap setup` (see [INSTALL.md](../../INSTALL.md), including the generated PowerShell history Skill on native Windows).

## Usage

Open a new Claude Code chat and run `/cap` or ask in natural language (if `cap` is not installed yet, the Skill guides Claude to install `agent-capsule` first):

- **Save, hand off, or attach sessions:**
  - *"Use cap to save this conversation to my Desktop."*
  - *"Move this chat to DeepSeek Harness."*
  - *"Bring my latest Codex session for this project into Claude Code."*
  - *"Attach `~/Desktop/team-agent.capsule` to this project."*
- **Collect and revisit chat history:**
  - *"Use cap to collect my chat history across machines so I can revisit past decisions."*
  - *"Pack this computer’s chats into an `.hcapsule` file to bring to another machine."* (Private `.hcapsule` archives are compressed and unencrypted; local history can be queried directly without importing or restoring sessions into the sidebar.)
