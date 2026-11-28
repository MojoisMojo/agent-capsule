# 在 DeepSeek Harness 中使用 Capsule

把另一个应用里聊到一半的任务接到当前项目，也可以把磨合好的工作流发给队友。启用插件后，在聊天框输入 `/cap` 或 `/capsule` 即可使用，旧的 `/go` 命令仍然可用。

## 启用插件

在桌面端的插件管理页启用已安装的 Capsule。已安装独立命令行包时，也可用 `cap setup --dsh-desktop` 注册插件。如果提示配置被锁定，退出桌面应用，重新运行安装命令，再打开应用。使用 TUI 时，将安装包装入平时使用的配置。

```sh
dsh plugin --profile tui add ./agent-capsule-1.0.0.tgz
```

## 接着聊，或分享给队友

| 在聊天框输入 | 效果 |
| --- | --- |
| `/cap recent` | 查看本机不同应用中的最近会话和标题。 |
| `/cap grab 1` | 接入列表中的项目与对话，在项目侧栏选中新会话即可继续。 |
| `/cap grab "~/Desktop/reviewer.capsule"` | 将分享包挂载到当前项目。遇到文件冲突会停止导入。 |
| `/cap eject --to codex` | 在原项目中切换到一个新的 Codex 原生会话。 |
| `/cap export reviewer` | 审计所选历史和工作区骨架，写入 `~/Desktop/reviewer.capsule`。分享前请检查对话中的私密内容。 |
| `/cap setup` | 安装聊天 Skill，之后可以在 Codex 中用 `$cap` 唤起。 |
| `/cap help` | 查看预检、打包、恢复和传输命令。 |

请等当前轮次结束再打包。Capsule 会等待 DSH 将会话记录写入磁盘，迁移本身消耗零模型 Token。
