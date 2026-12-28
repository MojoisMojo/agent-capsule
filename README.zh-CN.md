<div align="center">
  <img src="docs/assets/logo-mark.svg" width="72" height="72" alt="Agent Capsule 图标">
  <h1>Agent Capsule</h1>
  <p>
    <a href="https://www.npmjs.com/package/agent-capsule"><img src="docs/assets/readme/package.svg" alt="agent-capsule 的 npm 包"></a>
    <a href="LICENSE"><img src="docs/assets/readme/license.svg" alt="MIT 许可证"></a>
    <a href="docs/MIGRATION-MATRIX.md"><img src="docs/assets/readme/harnesses.svg" alt="Codex、Claude Code、DSH、Pi 和 Antigravity 的迁移实测"></a>
  </p>
  <p>
    <a href="README.md">English</a> · <a href="https://agent-capsule.ai/">官网</a> · <a href="docs/USAGE.zh-CN.md">用户手册</a> · <a href="docs/README.md">开发文档</a>
  </p>
</div>

**换个 Agent，换台电脑，接着上次的工作。** Agent Capsule 能把对话、工具记录和改到一半的代码一起带走。你也可以用命令行或聊天插件跨客户端找回过去的讨论，把解决问题的那几轮问答分享给同事。

## 安装

在 macOS、Linux 或 WSL2 中准备好 Node.js 22+ 和 npm。下面的命令会安装正式版并配置本机客户端。

```sh
npm install -g agent-capsule@latest && cap setup && cap doctor
```

也可以把这句话发给 Agent。

```text
请按 https://github.com/agentcapsule/agent-capsule/blob/main/INSTALL.md 安装 Agent Capsule。
```

[原生 Windows](docs/USAGE.zh-CN.md#原生-windows) 需要 Node.js 22.13+。正式版支持聊天历史回顾。[从当前分支构建](docs/README.md#build-from-source)后，可以直接在 PowerShell 中迁移会话。npm 预览版是 `agent-capsule@next`。

## 换个客户端续聊

刚在 Codex 里修好一个 bug，想让 DeepSeek Harness（DSH）接手写回归测试？在项目目录先运行第一行，选一条已完成的会话，再把第二行的 `1` 换成对应编号。

<!-- quickstart:begin -->
```sh
cap sessions
cap move 1 --to dsh
```
<!-- quickstart:end -->

在 DSH 里打开新会话，直接说「给刚才修的 bug 补个回归测试吧」。改过的代码还在原目录。如果显示 `queued`，请打开 DSH 并启用 Capsule 插件，等待会话出现。

Codex、Claude Code、DSH 和 Pi 支持双向迁移。Antigravity 能导出会话，接收时只能挂载项目上下文。迁移不调用模型，续聊由目标客户端计费。[迁移实测](docs/MIGRATION-MATRIX.md)

[只用 Codex 体验样例](docs/USAGE.zh-CN.md#体验样例) · [免账号离线体验](examples/quickstart/README.md) · [观看交接演示](docs/assets/demos/claude-to-codex-cli.mp4)

## 还能做什么

- **[换台电脑继续工作](docs/USAGE.zh-CN.md#跨设备交接)**。把会话和项目文件打包成 `.capsule`。只加载可信文件，恢复到新目录，或先备份已有改动。
- **[检索过去的聊天](docs/USAGE.zh-CN.md#跨设备检索)**。用 `cap recall --local` 汇总本机聊天，再用 `cap history "缓存"` 搜索。[收集 ChatGPT 和 Gemini](docs/USAGE.zh-CN.md#导入网页聊天) · [办公助手](docs/OFFICE-RECAP.md)。本机历史以明文保存，导出的 `.hcapsule` 文件未加密。
- **[分享解决方案](docs/USAGE.zh-CN.md#分享解决方案)**。选几轮问答，去掉项目文件，审计后再人工检查对话里有没有私人信息。

### 年度汇总

新开一个对话，试着这样问 Agent。

> 请使用 cap 尽可能回顾这一年来你所认识的我。有哪些事让我改变了想法？你是从哪几次对话里发现的？

## 项目资料

[构建与测试](docs/README.md#build-from-source) · [会话格式](docs/session-formats/README.md)

构建后运行 `npm pack --ignore-scripts`，当前源码生成的包为 `agent-capsule-1.3.0.tgz`。

独立社区项目，与各客户端厂商无隶属关系。[MIT 许可证](LICENSE) · [评测数据许可证](benchmark/context-bench/LICENSE) · [来源声明](benchmark/NOTICE.md)

<p align="center">
  用微信扫码加入 Agent Capsule 用户交流群。<br>
  <img src="docs/assets/readme/wechat-group.png" width="240" alt="Agent Capsule 微信交流群二维码">
</p>
