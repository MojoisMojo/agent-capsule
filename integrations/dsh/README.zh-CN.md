# 在 DeepSeek Harness 中使用 Capsule

直接在 DeepSeek Harness 聊天框里用 `/cap`（或 `/capsule`）保存、迁移、分享或挂载编程会话，纯本地执行，消耗 0 个模型 Token。

## 启用插件

在 DSH Desktop 或 Web 里，直接发给 Agent 这句话。

> 请按 `https://raw.githubusercontent.com/agentcapsule/agent-capsule/main/INSTALL.md` 帮我安装当前 DSH 的 Agent Capsule 插件。如果已经装过，先检查更新，升级前问我。

有插件管理工具时，Agent 可以在当前对话里完成安装或更新。如果需要先移除旧版、授权安装脚本或重启，Agent 会告诉你。单独运行 `/cap update` 只检查版本并显示升级方法。

也可以手动安装。用 `npm view agent-capsule@latest version` 查出版本号，在「插件 → 添加插件」输入 `agent-capsule@<版本号>`。按提示确认替换、审阅脚本权限并重载。指定精确版本可避开 pnpm 的 24 小时冷却期。

如果你已经全局安装了命令行工具（`npm install -g agent-capsule`），也可以在终端配置插件或配套 Skill：

```sh
cap setup --dsh-profile desktop   # Web 端使用 --dsh-profile web
dsh plugin --profile tui add agent-capsule@VERSION   # TUI 端使用
```

插件启用后，新开对话就能说「用 cap 汇总各台机器上的聊天记录，让我选一下机器」。汇总后可以直接追问。插件自带命令行工具，无需全局安装。自然语言请求直接发给 Agent，使用下表中的命令时再加 `/cap`。

## 常用命令

在 DSH 桌面版输入 `/cap load ` 后，点「＋ → 文件」选取 `.capsule`，也可以把它拖入输入框。加上 `--into ./review-copy` 可恢复到新目录。DSH Web 请填写运行 DSH 的机器上的文件路径。

| 在聊天框输入 | 会做什么 |
| --- | --- |
| `/cap sessions` | 列出当前项目里最近的会话（加 `-a` 搜索本机所有项目）。 |
| `/cap recall` | 选择要和本机一起汇总的 SSH 机器。只收本机加 `--local`。记录以明文保存在本机，下一轮模型只收到简短回执。用 `/cap history --status` 查看上次本机汇总时间。 |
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
