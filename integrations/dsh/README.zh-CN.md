# 在 DeepSeek Harness 中使用 Capsule

把在别的工具里聊到一半的任务直接接过来继续干，或者把你调顺的工作流打包发给队友。启用插件后，在聊天框输入 `/cap` 或 `/capsule` 就能开始用。

## 启用插件

在 **DeepSeek Harness 桌面端**左侧打开「插件 → 添加插件」，输入 `agent-capsule`，并在 **desktop** 配置中启用。如果你已经全局装好了 CLI（`npm install -g agent-capsule`），也可以直接运行 `cap setup --dsh-desktop` 自动接入；要是提示配置正被占用，先退出桌面端，再跑一次 `cap setup --dsh-desktop` 后重新打开即可。如果你平时用 TUI，把它装进对应的配置里就行：

```sh
dsh plugin --profile tui add agent-capsule
```

## 接着聊，或打包发给队友

| 在聊天框输入 | 会做什么 |
| --- | --- |
| `/cap recent` | 列出本机各个工具里最近的对话标题和所在目录。 |
| `/cap grab 1` | 把列表里的第一条对话连同项目接过来，在左侧栏点开新出现的会话就能接着聊。 |
| `/cap grab "~/Desktop/reviewer.capsule"` | 把别人发来的胶囊挂进你当前打开的项目；撞上同名文件冲突会直接停下，不会覆盖本地文件。 |
| `/cap eject --to codex` | 保留原项目目录不动，把当前对话转成一条新的 Codex 会话继续。 |
| `/cap export reviewer` | 自动剔除杂物、检查有没有漏掉密钥隐私，在桌面上生成 `~/Desktop/reviewer.capsule`。发出去前记得自己再扫一眼对话记录。 |
| `/cap setup` | 顺手给 Codex 和 Claude Code 装好聊天 Skill，之后在 Codex 里用 `$cap` 就能直接呼出。 |
| `/cap help` | 查看预检、打包、恢复和跨机同步的全部命令。 |

记得等当前这一轮回复跑完再打包——Capsule 会等 DSH 把会话日志完整落盘，整个迁移过程纯本地执行，消耗 0 个模型 Token。

按列表序号或本地目录接过来的对话会直接连着原项目，左侧栏刷出新会话后点开就能继续改同一份代码。打包带走时会自动跳过 `node_modules`、`.venv` 等未纳入版本管理的环境与构建缓存，并提示跳过了哪些指向项目外部的软链接；如果希望遇到外部软链接直接报错停下，加上 `--strict-symlinks` 即可。
