[English](README.md) | [简体中文](README.zh-CN.md)

# 让你的 Agent，在不同 Harness 之间自由流转！

不必重讲上下文，不必丢掉改了一半的工作——在 DeepSeek Harness、Codex、Claude Code、Pi 以及不同设备之间无缝接力。

![同一份数据集任务出现在 Codex Desktop、桌面和手机上的 DeepSeek Harness、Claude Code 与 Pi 中。](hero-zh.webp)

## 有 Capsule，不再被机器困住了。

你去哪 Agent 去哪，不用再守着机器等 Agent 结果。

![烧烤小分队来喊小姚。她的数据集管线还没跑完，伙伴指给她看可以接力的服务器和手机。](bbq-zh.webp)

## 逃离 GPT 大作战

模型和 Harness 变笨了，带着所有的历史对话和记忆奔赴更好的平台。

![小杜在 Codex 里问什么是 ROP，小姚帮他把原对话带到 DeepSeek Harness，接着讨论。](rop-zh.webp)

## 技能的传授！

可以用一下，你的 Agent 吗？（Capsule 是动态 Skill）

![小邹手里的旧 skill 没讲新管线，小姚帮小杜把这些天的经验和原有 skill 一起装进胶囊，交给小邹。](skill-zh.webp)

## 30 秒开始流转

1. 在 DeepSeek Harness Desktop 打开**插件 → 添加插件**，选择本地的 `agent-capsule` 安装包（`.tgz`），在 desktop 配置中启用。
2. 在聊天框输入 `/cap` 看最近的会话。输入 `/cap grab 1` 接过第一条，点左侧栏里的对话就能继续。
3. 输入一次 `/cap setup`。以后在 Codex 里喊 `$cap`，在 Claude Code 里喊 `/cap`，就能把当前对话带去 DSH。

<details>
<summary>命令行速查、同步实测与能力矩阵</summary>

```sh
cap sessions
cap pack
cap open --to dsh
```

Capsule 在本机复制已保存的对话与选定的项目文件，并转换历史工具调用，迁移本身消耗 0 个模型 Token。换设备后，管线从它自己保存的检查点继续。

Apple Silicon 热缓存实测：1 个 1 GiB 文件、5,000 个小文件和 256 轮对话，工作区无改动时，保存并推送共用时 127 ms。

[计时记录](../../../benchmark/capabilities/warm-trials.json) · [能力矩阵](../../MIGRATION-MATRIX.md)

</details>

_实验室故事为虚构，画中软件界面按剧情复原。_
