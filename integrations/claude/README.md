# Capsule for Claude Code

For chat history on Windows, Linux or macOS, follow [the installation guide](../../INSTALL.md) to set up the command launcher and Skill. Ask “Package my local chats so I can review them”, then ask about past decisions. The private .hcapsule is unencrypted. You can query local history without importing or restoring chats. On native Windows use the generated PowerShell Skill.

Install Agent Capsule natively inside Claude Code from this repository marketplace:

```text
/plugin marketplace add agentcapsule/agent-capsule
/plugin install agent-capsule@agent-capsule
```

Or install the CLI globally via `npm install -g agent-capsule` and wire up every detected client at once with `cap setup` (see [INSTALL.md](../../INSTALL.md)).

## Usage

Open a new Claude Code chat and run `/cap` (or ask Claude to save, move, or attach a `.capsule` archive in natural language). If the `cap` CLI is not installed yet on your machine, the Skill guides Claude to install `agent-capsule` first.

Common workflows:

- `/cap` or ask: *"Save this conversation to my Desktop."*
- *"Move this chat to DeepSeek Harness."*
- *"Bring my latest Codex session for this project into Claude Code."*
- *"Attach `~/Desktop/team-agent.capsule` to this project."*
