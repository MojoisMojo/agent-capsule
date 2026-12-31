# 在 DeepSeek Harness 中使用 Capsule

用自然语言找回之前的讨论、迁移会话或分享经验。也可以直接使用插件的快捷命令，操作在本机完成，不调用模型。

## 启用插件

在 DSH Desktop 或 Web 里，选一句发给 Agent。

**正式版（默认）**

```text
请按这份指南在当前 DSH 中安装 Agent Capsule 正式版插件。
https://raw.githubusercontent.com/agentcapsule/agent-capsule/dev/INSTALL.md
```

**预览版**

```text
请按这份指南在当前 DSH 中安装 Agent Capsule 预览版插件。
https://raw.githubusercontent.com/agentcapsule/agent-capsule/dev/INSTALL.md
```

Agent 会检查已有安装，升级前先征得同意。按客户端提示批准操作或重启。插件自带运行工具，无需全局安装。

## 在 Agent 里

新开对话，问「用 cap 汇总这台电脑上的聊天」。结果会列出收录的编程和办公客户端、办公账号数。接着问「其他项目也遇到过这个超时吗？上次怎么解决的？」本机有桌面时，想顺手收集 ChatGPT、Gemini 和豆包 的网页聊天，5 分钟内点开回复里的链接即可。

要打开胶囊，桌面版点「＋ → 文件」或把文件拖进聊天框，再说「用 cap 把这个胶囊恢复到一个新目录」。Web 版请提供运行 DSH 的机器上的文件位置。

## 手动安装

用 `npm view agent-capsule@latest version` 查询正式版版本号，或用 `npm view agent-capsule@next version` 查询预览版。在「插件 → 添加插件」输入 `agent-capsule@<版本号>`。按提示确认替换、审阅脚本权限并重载。指定精确版本可避开 pnpm 的 24 小时冷却期。

如果你已经全局安装了命令行工具（`npm install -g agent-capsule`），也可以在终端配置插件或配套 Skill：

```sh
cap setup --dsh-profile desktop   # Web 端使用 --dsh-profile web
dsh plugin --profile tui add agent-capsule@VERSION   # TUI 端使用
```

## 快捷命令参考

仅在想直接操作插件时使用。历史以明文保存在运行 DSH 的电脑上，下一轮模型只收到简短回执。

| 快捷命令 | 会做什么 |
| --- | --- |
| `/cap sessions` | 列出当前项目里最近的会话（加 `-a` 搜索本机所有项目）。 |
| `/cap recall` | 选择 SSH 主机，远端只读取受支持的编程客户端。加 `--local` 时汇总本机受支持的来源，包含全部本机办公账号。 |
| `/cap recall --harness codex,workbuddy` | 只汇总这两个客户端。 |
| `/cap recall --harness chatgpt,gemini --web-range year` | 在本机桌面打开浏览器，收集近一年的网页聊天。 |
| `/cap history "缓存"` | 离线查找本机历史。省略关键词可浏览，拿到 ID 后用 `/cap history --session <id>` 阅读原文。 |
| `/cap move 1 --to dsh` | 把列表里的第 1 条会话接过来，在左侧栏点开新出现的会话即可接着聊。 |
| `/cap load "~/Desktop/reviewer.capsule" --attach .` | 把别人发来的 `.capsule` 挂进当前项目；遇上同名文件冲突会直接停下，不会覆盖本地文件。 |
| `/cap move --to codex` | 保留原项目目录不动，把当前对话转成一条新的 Codex 会话继续（也支持 `--to pi` / `--to claude`）。 |
| `/cap save -t my-work` | 把当前对话保存到本地镜像库（加 `-o "~/Desktop/my-work.capsule"` 可顺便导出文件，支持 `-w none\|used\|git\|all`，也可用 `-c`/`-s`/`-p` 独立控制对话深度、技能和路径）。 |
| `/cap save --share -t reviewer -o "~/Desktop/reviewer.capsule"` | 默认保留有回复的对话，在副本中遮盖个人主目录、Git 远端和长十六进制标识并自动审计，回执中会提示剩余风险；发给队友前建议再看一眼，或用 `/cap audit "~/Desktop/reviewer.capsule"` 查看详情。 |
| `/cap setup` | 顺手给 Codex、Claude Code 和 Antigravity 安装配套的 `$cap` / `/cap` Skill。 |
| `/cap update` | 检查当前安装版本，获取此安装来源的精确升级步骤。 |
| `/cap help` | 查看核心命令列表（`/cap help --all` 查看全部高级选项）。 |

请等当前这一轮回复跑完再保存或迁移——Capsule 会等待 DSH 把会话日志完整落盘，整个过程不消耗模型 Token。打包时会自动跳过 `node_modules`、`.venv` 等未跟踪环境与构建缓存，并提示跳过的外部软链接；如希望遇到外部软链接直接报错停下，可加上 `--strict-symlinks`。
