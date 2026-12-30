<div align="center">
  <img src="docs/assets/logo-mark.svg" width="72" height="72" alt="Agent Capsule 图标">
  <h1>Agent Capsule</h1>
  <p>
    <a href="https://www.npmjs.com/package/agent-capsule"><img src="docs/assets/readme/package.svg" alt="agent-capsule 的 npm 包"></a>
    <a href="LICENSE"><img src="docs/assets/readme/license.svg" alt="MIT 许可证"></a>
    <a href="docs/MIGRATION-MATRIX.md"><img src="docs/assets/readme/harnesses.svg" alt="Codex、Claude Code、DSH、Pi 和 Antigravity 的迁移实测"></a>
  </p>
  <p><strong>换个 Agent，换台电脑，接着上次的工作。</strong></p>
  <p>Agent Capsule 把对话、工具记录和项目文件打包成一枚可以带走的胶囊。</p>
  <p>
    <a href="README.md">English</a> · <a href="https://agent-capsule.ai/">官网</a> · <a href="docs/USAGE.zh-CN.md">用户手册</a> · <a href="docs/README.md">开发文档</a>
  </p>
</div>

## 功能亮点

- **[跨客户端续聊](#会话迁移)**　换个 Agent，保留之前的讨论、工具调用和工作进度。
- **[跨设备交接](#换台电脑继续工作)**　带走会话、项目文件和未提交的代码改动。
- **[聊天汇总与检索](#聊天汇总)**　在本机统一检索来自不同客户端、SSH 远端和网页的聊天记录。
- **[分享经验](#分享解决问题的经验)**　打包工作流程和 Skill，也可以只分享解决问题的几轮问答。
- **本地迁移**　会话转换在本机完成，无需调用大模型。

<a id="安装"></a>

## 安装和更新

**环境要求**　需要 npm 和 Node.js 22+。

**方式一 · 交给 Agent**　把下面的提示词发给 Codex、Claude Code、DeepSeek Harness（DSH）、Pi、Antigravity 或[其他能在本机执行命令的 Agent](docs/USAGE.zh-CN.md#其他-agent)。

```text
请按指南安装或更新 Agent Capsule 最新的正式版。
https://raw.githubusercontent.com/agentcapsule/agent-capsule/dev/INSTALL.md
```

<details>
<summary>安装预览版</summary>

```text
请按指南安装或更新 Agent Capsule 最新的预览版。
https://raw.githubusercontent.com/agentcapsule/agent-capsule/dev/INSTALL.md
```

</details>

**方式二 · 在终端里**

**安装**　默认安装正式版。安装预览版时，把 `@latest` 换成 `@next`。

```sh
npm install -g agent-capsule@latest && cap setup && cap doctor
```

<details>
<summary>在 Windows PowerShell 中安装</summary>

```powershell
npm.cmd install -g agent-capsule@latest
cap.cmd setup
```

</details>

**更新**　正式版用 `cap update`，预览版用 `cap update --next`。

## 快速上手

<a id="换个客户端续聊"></a>

### 会话迁移

**在 Agent 里**　打开[支持接收会话的客户端](docs/MIGRATION-MATRIX.md)，发这句话。

```text
用 cap 列出最近的会话，我想选一段转到这里继续。
```

选好后，按提示打开迁移过来的会话，就能接着聊。

**在终端里**　在项目目录列出会话，再按编号迁移。下面将第 1 条会话转到 DSH。

<!-- quickstart:begin -->
```sh
cap sessions
cap move 1 --to dsh
```
<!-- quickstart:end -->

<a id="汇总和检索聊天记录"></a>

### 聊天汇总

```text
用 cap 帮我汇总所有机器上的聊天记录到本机，如果机器太多就让我选择。
```

[网页聊天](docs/USAGE.zh-CN.md#导入网页聊天)较多时，首次收集可能需要较长时间。汇总后，告诉 Agent 你记得的关键词，就能找回原对话。

## 更多应用场景

### 换台电脑继续工作

| 在 Agent 里这样说 | 接下来会发生什么 |
| --- | --- |
| 用 cap 把这段对话和项目文件打包，我要换台电脑继续。 | 你会得到一个 `.capsule` 文件，可以传到另一台电脑。 |
| 用 cap 把这个胶囊恢复到新目录，在 Codex 里继续。 | 把文件交给新电脑上的 Agent，它会恢复项目并告诉你在哪儿打开会话。 |

### 分享解决问题的经验

```text
用 cap 把刚才解决问题的那几轮问答打包成纯文字胶囊，方便我分享给同事。
```

同事能看到排查过程，项目文件留在你这里。分享前请检查对话里有没有私人信息。

### 年度汇总

想读一封写给自己的年终信？把这段话发给 Agent。

```text
我们已经认识了很久，这一年里，你也见过许多不同状态下的我。
我想知道，在今年即将结束的时候，你有什么想对我说的话。
可以是你对我的观察、理解和新发现，可以是我自己尚未意识到的东西，也可以是你想提醒我、反驳我、肯定我，或者一直没有机会告诉我的事情。
不必刻意讨好我，不必为了安慰而安慰，也不必遵循任何固定的结构。请不要局限于我们最近的聊天，使用 cap 尽可能回顾这一年来你所认识的我。
至于写什么、怎么写、写多长，都由你决定。
我想读一封真正写给我的、属于 2026 年的信。
```

想要年度胶囊和分享海报，可以用 [Capsule Recap](https://github.com/agentcapsule/recap) 技能。

```text
请从 GitHub 仓库 agentcapsule/recap 安装 capsule-recap 技能，带我生成 2026 年度胶囊。
```

## 文档与开发

[用户手册](docs/USAGE.zh-CN.md) · [迁移教程](examples/quickstart/README.md) · [迁移兼容性](docs/MIGRATION-MATRIX.md) · [开发文档](docs/README.md) · [参与贡献](CONTRIBUTING.md)

## 社区与项目声明

欢迎在 [GitHub Issues](https://github.com/agentcapsule/agent-capsule/issues) 反馈问题，或扫码加入微信交流群。

<p align="center">
  <img src="docs/assets/readme/wechat-group.png" width="240" alt="Agent Capsule 微信交流群二维码">
</p>

Agent Capsule 是独立社区项目，与各客户端厂商无隶属关系。[MIT 许可证](LICENSE) · [评测数据许可证](benchmark/context-bench/LICENSE) · [来源声明](benchmark/NOTICE.md)

## 贡献者

感谢每一位参与 Agent Capsule 开发、测试和[官网](https://github.com/agentcapsule/capsule-landing)设计的伙伴。

[![Agent Capsule 贡献者](https://contributors-img.web.app/image?repo=agentcapsule/agent-capsule&max=105&columns=15)](https://github.com/agentcapsule/agent-capsule/graphs/contributors)

### [Capsule Recap](https://github.com/agentcapsule/recap) 致谢

[![Capsule Recap 贡献者](https://contributors-img.web.app/image?repo=agentcapsule/recap&max=105&columns=15)](https://github.com/agentcapsule/recap/graphs/contributors)
