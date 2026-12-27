# 用办公助手的对话做年终回顾

先用 `cap recall` 选择来源，再用 `cap history` 查找自己的发言。下列入口仅用于只读历史。原客户端不需要接收会话，Capsule 不会代登录、从云端拉取数据或续聊。

## 选来源

| 产品 | 命令 | 能读取的范围 |
| --- | --- | --- |
| 腾讯 WorkBuddy | `cap recall --local --harness workbuddy` | 本机任务索引所列的项目 JSONL，按账号选择，跳过标记为已删除、归档或非本机的任务 |
| 千问办公 | `cap recall --local --harness qwenwork` | 本机分区中的 SQLite。找不到分区库时，读旧版项目 JSONL |
| 豆包工作 | `cap recall import pages.json --harness doubao-work` | 用户选定的消息页。也可单独导入一个主助手的 `trajectory.jsonl`，轨迹没有可靠日期 |
| 豆包 CLI | `cap recall import pairs.json --harness doubao-cli` | 一份问答 JSON，独立于豆包工作 |
| 百度搭子企业版 | `cap recall import events.json --harness dumate` | 一个会话的主线程消息事件。只有服务器处理时间时保留为无日期 |

以上是基于公开资料和合成样本的预览，客户端版本、账号和入口会影响覆盖范围。建议先选一段已知的对话，核对首尾发言、日期和缺口。普通的 `cap recall --local` 不扫描办公产品。需要两家时可用 `cap recall --local --harness workbuddy,qwenwork`。

数据库读取请用 Node.js 22.13 或更新版本。WorkBuddy 使用用户目录中的 `.workbuddy/workbuddy.db` 和 `.workbuddy/projects`。千问办公使用 `.qwenworkcn/.harness` 下的分区库或 `.qwenworkcn/projects`。遇到多个账号或分区时，按提示用一个产品和一个短编号重试，例如 `cap recall --local --harness workbuddy --profile ID`。编号不会显示账号名。旧版千问项目目录视为一个来源，若多人共用目录，请改用单文件导入。

## 导入已有文件

只选本人有权使用的单个文件，每个文件上限 64 MiB。保留原始结构，勿让模型重写或补全记录。以下是当前识别的格式，尚未逐一在登录客户端验收。

- **WorkBuddy 和千问办公**都可以 `cap recall import session.jsonl --harness workbuddy` 的形式导入，替换成实际产品。只读指定日志时，无法核对客户端索引中的归档、删除或账号状态。避免同时用两种入口收同一段历史。
- **千问办公**还可尝试 `cap recall import chat.md --harness qwenwork`。首行需标明「千问办公」或「QwenWork」，正文用单独一行的 `## 用户` 和 `## 千问` 交替分段。纯文本可用单独一行的「用户：」和「助手：」。这两种文本均按无日期收录。[官方导出能力](https://docs.qwenwork.cn/release-notes/desktop)随版本变化。
- **豆包工作**接受 [会话工具](https://github.com/qiqi0126/dsh-doubao-bridge) 返回的 `im_get_conversation_messages` 消息页，一页、页数组或 `{"pages":[...]}` 均可。每页要有 `conversation.id` 或 `conversation_id`，以及 `turns[].items[]`。使用轮次与消息 ID 或序号，合并重叠页，标记已知截断和序号缺口。只有会话标题或列表时无法导入。桌面端、豆包内工作入口和飞书的可见范围可能不同。
- **豆包 CLI** 可从 [支持导出的版本](https://www.doubao.com/work/docs/zh-cn/articles/571688244493-cli-changelog) 运行 `doubao --export ID`。目前识别 `[{"question":"问题","answer":"回答"}]` 或 `turns`、`messages`、`qa_pairs` 内的相同结构。双方可分别带 `created_at`。其他版本的字段需要另行核对。
- **百度搭子企业版**接受[会话事件历史](https://cloud.baidu.com/doc/Dumate/s/Pmwbl2gn3)单页或按升序排列的同一会话各页。读取 `data` 中的 `user.message` 和 `agent.message` 文本，忽略工具、思考和子线程。请勿把访问凭据写进文件。

## 核对年度数字

```sh
cap history --status --year 2026 --json
cap history "预算" --year 2026 --role user --harness workbuddy --json
cap history --session SESSION_ID --json
```

把年份和会话编号换成实际值。`annual.clients` 按 UTC 消息时间统计各产品当年的会话数、消息数、用户发言和助手回复。跨年会话只计落在当年的消息。`coverage` 的无日期发言、无日期回复和部分收录会话数覆盖所有年份。未注明日期的内容仍可搜索。不要用文件修改时间或任务时间补日期。个人年报还需核对定时任务和跨产品迁移副本。

同一份文件改名后再次导入会计为重复。遇到同一会话的不同内容，默认保留原版，明确要两份才用 `--on-conflict keep-both`。采集回执的 `issues` 和搜索结果的 `gaps` 可辅助核查。仅可见文本标记为 `visible-only`，已知缺口标记为 `incomplete-log`。

## 换机

```sh
cap recall export --harness workbuddy,qwenwork,doubao-work -o office.hcapsule
cap recall import office.hcapsule
```

第一条在源机器执行，只打包所选产品已收录的记录。多身份时一次选择一个产品并指定 `--profile ID`。安全传输文件后，在另一台安装了支持这些来源的版本的机器上执行第二条。历史索引和压缩包都包含未加密的对话正文，请妥善保管。
