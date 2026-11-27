[English](README.md) | [简体中文](README.zh-CN.md)

# 把正在干活的 Agent，装进胶囊带走。

在 Codex、Claude Code、DeepSeek Harness 和 Pi 之间接力，把上下文、改到一半的文件和反复纠正过的习惯一起带走。

![Codex 与 DeepSeek Harness 接力修改同一篇论文。](hero-zh.webp)

## 带上改了一半的稿，换个模型往下写。

摘要在 Codex 改到一半，额度用完了。在 DeepSeek Harness 接过这段会话，说句“引言也按刚才那条规则改”，就能往下写。

![main.tex 和编辑约定随对话切换到另一个窗口。](relay-zh.webp)

## 把昨天的对话，接到眼前这个窗口。

在 DeepSeek Harness 或 Pi 输入 /cap 查看最近的会话，输入 /cap grab 1 接管选中的项目。在 Codex 里也可以喊 $cap 把当前对话交给另一个工具。

![用 /cap grab 1 选择并接管最近的论文会话。](recent-zh.webp)

## 一份小文件，交接一套审稿习惯。

让 $cap 留下值得教给队友的示范和审稿约定，把经过审计的 paper-reviewer.capsule 发过去。队友打开自己的论文项目，在 /cap grab 后填上文件路径，就能拿自己的稿件继续练。

![队友用分享来的工作流审阅 student.tex。](share-zh.webp)

## 从聊天框开始

打开 DeepSeek Harness Desktop 的插件管理页，将本地 agent-capsule 安装包（.tgz）添加到 desktop 配置。插件加载后，在聊天框依次输入下面三行。

```text
/cap setup
/cap
/cap grab 1
```

setup 会为当前账户安装 Codex 和 Claude 技能。Codex 里喊 $capsule 或 $cap，Claude Code 里输入 /cap 即可。Pi 可安装同一个扩展包。在 DeepSeek Harness 或 Pi 输入 /cap export paper-reviewer.capsule，即可将通过审计的分享副本保存到桌面。

<details>
<summary>命令行、验证结果与技术报告</summary>

使用终端时可运行 cap pack 和 cap open --to dsh。迁移本身消耗 0 个模型 Token。实测覆盖的宿主、数据规模和边界见能力矩阵与专项报告。

[能力矩阵](../../MIGRATION-MATRIX.md) · [工具转换](../../BUILTIN-TOOL-DIALECTS.md) · [工作区策略](../../WORKSPACE-POLICY.md)

</details>

_设计预览使用虚构论文项目。窗口、对话和轮次数供场景演示。_
