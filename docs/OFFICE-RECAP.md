# 读取办公助手的对话记录

**在聊天里**，说「用 cap 汇总这台电脑上的聊天」，再问「上次在办公助手里讨论的上线方案，最后定了哪一天？」结果会说明收录了哪些客户端、各有几个本机账号。办公记录用于检索，不会在原客户端创建新会话。

**在终端里**，用`cap recall --local`汇总，`cap history`检索。默认收录本机支持采集的编程客户端、Qoder桌面端和CLI，以及下表前三个办公客户端。未安装的应用会自动跳过。SSH可读取选定远端的编程客户端和受支持的Qoder来源。

## 选来源

| 产品 | 命令 | 能读取的范围 |
| --- | --- | --- |
| 腾讯 WorkBuddy | `cap recall --local --harness workbuddy` | 按账号读取本机任务索引关联的 JSONL，包括未选项目时在首页发起的对话。跳过标记为已删除、归档或非本机的任务 |
| 千问办公 | `cap recall --local --harness qwenwork` | 本机分区中的 SQLite。找不到分区库时，读旧版项目 JSONL |
| 百度搭子个人版 | `cap recall --local --harness dumate` | 读取桌面端账号分区中的主会话和可见文本，排除已删除、已归档的记录及内部摘要 |
| Qoder 桌面 | `cap recall --local --harness qoder` | 只读本机普通任务中已完成的可见问答和原始时间 |
| Qoder CLI | `cap recall --local --harness qodercli` | 只读本机会话日志中的提问、最终答复和原始时间 |
| 豆包 | `cap recall import chat.json --harness doubao` | 按文件结构识别豆包工作的消息页或豆包 CLI 的问答。也可单独导入一个主助手的 `trajectory.jsonl`，轨迹没有可靠日期 |
| 百度搭子企业版 | `cap recall import events.json --harness dumate` | 一个会话的主线程消息事件。只有服务器处理时间时保留为无日期 |

用 `cap recall --local --harness codex,workbuddy,qwenwork` 可以混选编程和办公客户端。豆包工作、豆包 CLI 和百度搭子企业版通过文件导入。豆包网页版单独用 `cap recall --harness doubao-web` 从浏览器收集。

## 本机数据库

请使用 Node.js 22.13 或更新版本。默认收录所有本机账号。只想刷新一个账号时，用 JSON 回执里的 12 位短编号替换 `ID`，例如 `cap recall --local --harness dumate --profile ID`。编号不会显示账号名。

- **WorkBuddy** 使用用户目录中的 `.workbuddy/workbuddy.db` 和 `.workbuddy/projects`。已验证 Linux 5.11.8 登录后的桌面任务索引和随包 CodeBuddy CLI 的会话日志。
- **千问办公** 使用用户目录中的 `.qwenworkcn/.harness/<分区>/qwenwork/qwenwork.db`。已在 Linux 2.5.0 桌面端验证文字、文件、图片和连续追问。提问会去掉客户端附加的环境信息和图片缓存路径，保留图片文件名。旧版 `.qwenworkcn/projects` 视为一个来源，若多人共用目录，请改用单文件导入。
- **百度搭子个人版** 在 Windows 的 `%APPDATA%` 下查找 `qianfan-desktop-app/qianfan_desk_xdg/<分区>/data/opencode/opencode.db`。macOS 候选位置为用户目录的 `Library/Application Support` 下相同的相对路径，尚未实测。只读所选桌面分区，不扫描独立安装的 OpenCode、路由库或记忆库。

已在 Wine 中登录百度搭子 Windows 1.0.105 桌面端，验证图片、文本文件和跨轮追问。提问中能与本条消息附件对应的引用显示为 `@文件名`。不读取附件文件，跳过客户端标记的开场提示和执行进度，保留最终回复。

- **Qoder桌面端**目前读取macOS国际版和Windows CN版的本机数据库，要求SQLite的`user_version`为`85`。

## 导入已有文件

只选本人有权使用的单个文件，每个文件上限 64 MiB。保留原始结构，勿让模型重写或补全记录。以下是当前识别的格式，尚未逐一在登录客户端验收。

- **WorkBuddy 和千问办公**都可以用 `cap recall import session.jsonl --harness workbuddy` 导入，替换成实际产品。只读指定日志时，无法核对客户端索引中的归档、删除或账号状态。避免同时用两种入口收同一段历史。WorkBuddy 保留提问中的文件和图片引用，以及手动压缩前后的发言。跳过附件内容、图片本地路径块、工具输出、内部压缩消息和标记为失败的回复。
- **千问办公**还可尝试 `cap recall import chat.md --harness qwenwork`。首行需标明「千问办公」或「QwenWork」，正文用单独一行的 `## 用户` 和 `## 千问` 交替分段。纯文本可用单独一行的「用户：」和「助手：」。这两种文本均按无日期收录。旧版 JSONL 中标有 `isCompactSummary` 的摘要或标有 `isApiErrorMessage` 的请求错误会被跳过。[官方导出能力](https://docs.qwenwork.cn/release-notes/desktop)随版本变化。
- **豆包工作**接受 [会话工具](https://github.com/qiqi0126/dsh-doubao-bridge) 返回的 `im_get_conversation_messages` 消息页，一页、页数组或 `{"pages":[...]}` 均可。每页要有 `conversation.id` 或 `conversation_id`，以及 `turns[].items[]`。使用轮次与消息 ID 或序号，合并重叠页，标记已知截断和序号缺口。只有会话标题或列表时无法导入。桌面端、豆包内工作入口和飞书的可见范围可能不同。
- **豆包 CLI** 可从 [支持导出的版本](https://www.doubao.com/work/docs/zh-cn/articles/571688244493-cli-changelog) 运行 `doubao --export ID`。2.42.1 实测导出为 `[{"query":"问题","response":"回答"}]`，未提供发言时间。请使用导出文件，单次命令的 `--output-format json` 回执不包含完整会话。也兼容 `question` 和 `answer` 字段。问答数组可放在 `turns`、`messages` 或 `qa_pairs` 下。双方可分别带 `created_at`。
- **百度搭子企业版**接受[会话事件历史](https://cloud.baidu.com/doc/Dumate/s/Pmwbl2gn3)单页或按升序排列的同一会话各页。读取 `data` 中的 `user.message` 和 `agent.message` 文本，忽略工具、思考和子线程。请勿把访问凭据写进文件。

豆包工作和 CLI 的文件分开导入。统一用 `doubao` 查询两种来源，结果的 `harness` 字段保留 `doubao-work` 或 `doubao-cli`。需要单独筛选、导入或打包时，仍可用这两个名称。混合两种格式的文件会被拒绝。

这两个名称标识输入格式。Linux 上的 `doubao_cli` 目录包含客户端状态和日志，不能当作全部聊天正文的来源。工作端的任务列表与本地执行轨迹也可能没有完整对话。尚未确认同账号的 CLI 能否导出工作端的所有会话。当前豆包工作与百度搭子企业版文件仅通过合成样本验证。

```sh
cap recall import pages.json --harness doubao
cap recall import pairs.json --harness doubao
cap history --harness doubao --role user --json
```

## 读取数据

```sh
cap history --harness workbuddy --role user --json
cap history --session SESSION_ID --json
```

先按产品检索，再用返回的会话编号替换 `SESSION_ID`，按顺序读取双方消息。`items` 包括会话编号、产品、角色、正文、时间和行号。时间缺失时为 `null`。用 `--offset` 传入 `nextOffset` 继续翻页。检索结果可能缩短长消息，`truncated` 标明是否截短。需要完整可见正文时可使用下文的历史包。只有带日期的消息能通过 `--since` 和 `--until` 筛选。

同一份文件改名后再次导入会计为重复。遇到同一会话的不同内容，默认保留原版，明确要两份才用 `--on-conflict keep-both`。采集回执的 `issues` 和搜索结果的 `gaps` 可辅助核查。仅可见文本标记为 `visible-only`，已知缺口标记为 `incomplete-log`。

## 换机

```sh
cap recall export --index -o office.hcapsule
cap recall import office.hcapsule
```

第一条在源设备上运行，默认打包本机可导出的编程和办公记录，以及已入库的网页、豆包和百度搭子企业版记录。`--index` 同时刷新本机索引，可省略。历史索引和历史包都未加密，请私下传输后在另一台电脑运行第二条。

只想打包已收录的办公记录时，用 `cap recall export --harness workbuddy,doubao -o selected.hcapsule`。`doubao` 包含已有的豆包工作和 CLI 记录。只选一个桌面账号时，可指定一个产品并加 `--profile ID`。

只打包Qoder时，用`cap recall export --index --harness qoder,qodercli -o qoder.hcapsule`。`qoder`和`qodercli`分别对应桌面端和CLI，本机未安装的版本自动跳过。历史包可包含本机和已导入的Qoder历史，不含经SSH采回的记录。接收端导入后可检索、可用于Recap，不会恢复为Qoder原生会话，也不能续跑。
