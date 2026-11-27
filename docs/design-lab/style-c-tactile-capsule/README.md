[English](README.md) | [简体中文](README.zh-CN.md)

# Pack your working session into a Capsule.

Move between Codex, Claude Code, DeepSeek Harness and Pi with the conversation, project files and instructions you worked out together.

![Codex and DeepSeek Harness continue one paper conversation.](hero-en.webp)

## Take your half-finished draft with you.

Your abstract is halfway done in Codex. Bring the session into DeepSeek Harness and ask it to edit the introduction with the same rule.

![The same main.tex and editing rule move to a new chat.](relay-en.webp)

## Bring yesterday’s conversation into this window.

In DeepSeek Harness or Pi, type /cap to see recent conversations, then /cap grab 1 to take one over. In Codex, ask $cap to send your current conversation to another app.

![A recent conversation is selected with /cap grab 1.](recent-en.webp)

## Send your review routine in a single file.

Ask $cap to keep the examples and review rules you want to teach. Send the audited paper-reviewer.capsule file to a teammate, who can open their paper project and run /cap grab with the file path.

![A teammate uses a shared review routine on student.tex.](share-en.webp)

## Start in your chat

In DeepSeek Harness Desktop, open the plugin manager and add the local agent-capsule package (.tgz) to the desktop profile. Once Capsule is loaded, type the following in chat.

```text
/cap setup
/cap
/cap grab 1
```

Setup installs the Codex and Claude skills for your account. Call $capsule or $cap in Codex and /cap in Claude Code. Pi users can install the same package as a Pi extension. In DeepSeek Harness or Pi, /cap export paper-reviewer.capsule saves an audited share copy on your desktop.

<details>
<summary>CLI, verification and technical reports</summary>

Use cap pack and cap open --to dsh from a terminal if you prefer. Migration uses zero model tokens. See the measured routes and the implementation reports for the tested conditions.

[Capability matrix](../../MIGRATION-MATRIX.md) · [Tool translation](../../BUILTIN-TOOL-DIALECTS.md) · [Workspace policies](../../WORKSPACE-POLICY.md)

</details>

_Design preview with a fictional paper project. App chrome, dialogue and sample counts are illustrative._
