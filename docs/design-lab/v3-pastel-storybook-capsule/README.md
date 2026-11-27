[English](README.md) | [简体中文](README.zh-CN.md)

# Let your Agent flow freely across any Harness.

Keep every turn of memory, half-finished edits, and tuned habits intact across DeepSeek Harness, Codex, Claude Code, Pi, and all your devices.

![One dataset task across Codex Desktop, DeepSeek Harness on desktop and phone, Claude Code, and Pi.](hero-en.webp)

## With Capsule, you can leave your desk.

Your Agent goes where you go. No more staying late just to see how a run turns out.

![Yao’s friends invite her out for barbecue. Her dataset pipeline is still running. A labmate points from her laptop to a server and her phone.](bbq-en.webp)

## The great GPT escape

When your model or harness stops working for you, take the conversation and its memory somewhere better.

![Codex declines Du’s question about ROP. Yao brings his conversation into DeepSeek Harness, where the discussion continues.](rop-en.webp)

## Pass it on!

“Could I borrow your Agent?” A Capsule carries a skill and everything you’ve taught it since.

![An old skill leaves Zou stuck on a new pipeline. Yao shows Du how to pass his recent conversations and skill to Zou in a Capsule.](skill-en.webp)

## Get moving in 30 seconds

1. In DeepSeek Harness Desktop, open **Plugins → Add plugin**, select the local `agent-capsule` package (`.tgz`), and enable it in the desktop profile.
2. In chat, type `/cap` to see recent sessions. Enter `/cap grab 1` to bring in the first one, then select the conversation in the sidebar.
3. Type `/cap setup` once. In Codex, ask `$cap` to take your conversation to DSH. In Claude Code, ask `/cap`.

<details>
<summary>Terminal commands, performance and tested routes</summary>

```sh
cap sessions
cap pack
cap open --to dsh
```

Capsule copies the saved conversation and selected workspace files and translates tool history locally. Migration itself uses zero model tokens. On another machine, resume the pipeline from its own saved checkpoint.

On Apple Silicon, saving and pushing an unchanged workspace took 127 ms in the warm-cache test with one 1 GiB file, 5,000 small files and 256 turns.

[Timing receipts](../../../benchmark/capabilities/warm-trials.json) · [Capability matrix](../../MIGRATION-MATRIX.md)

</details>

_Fictional lab stories. The screens recreate the apps for the comics._
