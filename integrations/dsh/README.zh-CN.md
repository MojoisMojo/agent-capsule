# 在 DeepSeek Harness 中使用 Capsule

直接在 DeepSeek Harness 聊天框里用 `/cap`（或 `/capsule`）保存、迁移、分享或挂载编程会话，纯本地执行，消耗 0 个模型 Token。

## 启用插件

先运行 `npm view agent-capsule@latest version` 查询稳定版本号。在 DSH Desktop 或 Web 的「插件 → 添加插件」中输入 `agent-capsule@VERSION`，将 `VERSION` 换成该版本号。升级时确认替换并审阅安装脚本审批，再重新加载插件。精确版本可避开 pnpm 的 24 小时冷却期。

如果你已经全局安装了命令行工具（`npm install -g agent-capsule`），也可以在终端配置插件或配套 Skill：

```sh
cap setup --dsh-profile desktop   # Web 端使用 --dsh-profile web
dsh plugin --profile tui add agent-capsule@VERSION   # TUI 端使用
```

## 常用命令

| 在聊天框输入 | 会做什么 |
| --- | --- |
| `/cap sessions` | 列出当前项目里最近的会话（加 `-a` 搜索本机所有项目）。 |
| `/cap move 1 --to dsh` | 把列表里的第 1 条会话接过来，在左侧栏点开新出现的会话即可接着聊。 |
| `/cap load "~/Desktop/reviewer.capsule" --attach .` | 把别人发来的 `.capsule` 挂进当前项目；遇上同名文件冲突会直接停下，不会覆盖本地文件。 |
| `/cap move --to codex` | 保留原项目目录不动，把当前对话转成一条新的 Codex 会话继续（也支持 `--to pi` / `--to claude`）。 |
| `/cap save -t my-work` | 把当前对话保存到本地镜像库（加 `-o "~/Desktop/my-work.capsule"` 可顺便导出文件，支持 `--workspace-mode full\|skeleton\|none`）。 |
| `/cap share reviewer` | 自动检查密钥和敏感路径，在桌面上导出精简工作流 `~/Desktop/reviewer.capsule`（发给队友前建议再看一眼保留的对话）。 |
| `/cap setup` | 顺手给 Codex、Claude Code 和 Antigravity 安装配套的 `$cap` / `/cap` Skill。 |
| `/cap update` | 检查当前安装版本，获取此安装来源的精确升级步骤。 |
| `/cap help` | 查看核心命令列表（`/cap help --all` 查看全部高级选项）。 |

请等当前这一轮回复跑完再保存或迁移——Capsule 会等待 DSH 把会话日志完整落盘，整个过程不消耗模型 Token。打包时会自动跳过 `node_modules`、`.venv` 等未跟踪环境与构建缓存，并提示跳过的外部软链接；如希望遇到外部软链接直接报错停下，可加上 `--strict-symlinks`。
