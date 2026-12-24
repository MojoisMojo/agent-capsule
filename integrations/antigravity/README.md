# Capsule for Antigravity

For chat history on Windows, Linux or macOS, follow [the installation guide](../../INSTALL.md) to set up the command launcher and Skill. Ask “Package my local chats so I can review them”, then ask about past decisions. The private .hcapsule is unencrypted. You can query local history without importing or restoring chats. On native Windows use the generated PowerShell Skill.

Install this bundle as an Antigravity plugin (for example by copying `integrations/antigravity/` into `~/.gemini/config/plugins/agent-capsule`), or install the CLI globally (`npm install -g agent-capsule`) and run `cap setup --antigravity` (see [INSTALL.md](../../INSTALL.md)).

## Usage

Open a new Antigravity chat and invoke `/cap` (or ask to list sessions, save a conversation to Desktop, move the chat to DeepSeek Harness / Codex / Pi / Claude Code, or attach a `.capsule` file). If `~/.capsule/bin/cap` is not installed yet, the Skill instructs the agent to install `agent-capsule` first.
