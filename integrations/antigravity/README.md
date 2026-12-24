# Capsule for Antigravity

Save or hand off Antigravity conversations to DeepSeek Harness, Codex, Pi, or Claude Code, attach shared `.capsule` rules and skills, or collect and search past chats across clients and machines.

Install this bundle as an Antigravity plugin (for example by copying `integrations/antigravity/` into `~/.gemini/config/plugins/agent-capsule`), or install the CLI globally (`npm install -g agent-capsule`) and run `cap setup --antigravity` (see [INSTALL.md](../../INSTALL.md), including the generated PowerShell history Skill on native Windows).

## Usage

Open a new Antigravity chat and ask with `cap` in natural language (or invoke `/cap`; if `~/.capsule/bin/cap` is not installed yet, the Skill instructs the agent to install `agent-capsule` first):

- **Save, hand off, or attach workflows:** *"Use cap to save this conversation to Desktop"*, *"Move this chat to DeepSeek Harness"*, or *"Attach `~/Desktop/team-agent.capsule` to this project"*.
- **Collect and revisit chat history:** *"Use cap to collect my chat history across machines so I can revisit past decisions"*, or ask for a local `.hcapsule` file to transfer offline (private `.hcapsule` files are unencrypted, and local history can be queried without importing or restoring chats).
