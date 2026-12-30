# 跨设备、跨 Harness 的 Agent Migration

## 产品、迁移机制和验收对象

Agent Capsule 是会话态 agent 的保存、恢复、派生和同步工具。底层 agent migration 捕获原生会话、当前模型视图、工作区和选定资源，目标 runtime 继续对话并执行工具。`cap` 提供 `save`、`load`、`fork`、`sync`、`migrate`，支持镜像 v1。本文把设备路径变化和 Harness 数据模型变化放进同一个恢复过程讨论。[公开实现](../../src/index.ts) · [CLI](../../src/cli.ts)

![Agent Capsule 的内容寻址镜像、原生恢复与跨 Harness 导入](assets/cross-platform.png)

迁移成功的检查点是目标发起下一轮请求并执行工具。同构测试比较完整 HTTP payload，在 workspace/resources 根路径映射后要求相等。异构测试验证有效历史的确定性转换、目标正常组装请求、工具调用配对和任务继续执行。推理发生在恢复后的业务运行阶段，迁移命令本身执行本地文件和对象操作。[同构与异构测试](../../test/integration.test.ts) · [运行时 fixture](../../test/runtime-runner.ts)

## 安装与用户交接入口

Pi扩展和DSH bundle都随包提供预构建迁移引擎，用户从各自原生包管理入口安装，在会话里使用`/cap save`、`load`、`fork`、`sync`与`migrate`。接收端的`/cap load`按自身harness导入镜像，`migrate --target`可准备指定harness的原生文件。对象库通过共享目录或文件传输工具传递，接收端使用自己的模型账户和全局扩展配置。Pi直接切换恢复的会话，DSH在Sessions提供新会话供用户选择。[原生安装说明](../../README.zh-CN.md) · [Pi扩展](../../integrations/pi/README.md) · [DSH插件](../../integrations/dsh/README.md)

## 从真实状态选择镜像格式

Pi 的 v3 JSONL 用 `parentId` 建立会话树，DSH 的 v4 JSONL 用 surface 表达当前有效历史。两者都有追加日志、压缩后仍保留的原始记录、少量改变的工作文件，以及目标继续读取的项目资源。Agent Capsule 选择 SHA-256 内容寻址对象库，分别表示 native segments、view messages、文件 chunks 和目录 trees。[Pi SessionManager](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/session-manager.ts) · [DSH Session](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/core/session/src/index.ts)

| 方案 | 对 agent 状态的作用 | Agent Capsule 的取舍 |
| --- | --- | --- |
| Tar 分层 | 一次封装和单文件传递方便 | 高频追加历史按独立对象复用 |
| Git 对象模型 | 内容寻址、目录树和 parent 关系成熟 | 复用 CAS 思路，以 agent image 定义对象关系 |
| SQLite bundle | 表、事务和索引可统一管理会话 | 原型选择直接文件对象，传输按可达图进行 |
| SHA-256 CAS | 日志尾段、消息、文件块独立去重 | 当前存储格式，JSON 根连接所有对象 |

对象库是普通目录，既可以在同机使用，也可以放在另一设备挂载的文件系统中。`migrate` 将 `save → sync → load` 串联，目标 `--to` 指向对象库，`--into` 指向新恢复目录。跨设备链路也可以先传递对象库，再在目标执行 `load`。[Store](../../src/store.ts) · [生命周期编排](../../src/cli.ts)

## Image v1 的对象图

镜像根的逻辑结构如下，示例中的对象 ID 使用简写。

```json
{
  "kind": "image",
  "version": 1,
  "harness": "pi",
  "harnessVersion": "1.5.2",
  "cwd": "/source/project",
  "resourceRoot": "/source/resources",
  "workspace": "workspace-tree-id",
  "resources": "resource-tree-id",
  "git": "git-tree-id",
  "native": ["segment-0-id", "segment-1-id"],
  "view": {
    "header": "view-header-id",
    "messages": ["message-0-id", "message-1-id"],
    "model": "model-id"
  },
  "parent": "previous-image-id",
  "redactions": {"count": 0, "excluded": []},
  "notes": []
}
```

`objects/<前两位>/<剩余 hash>` 保存对象字节，SHA-256 同时提供 identity 和读时完整性校验。目录 tree 连接文件或子目录，file node 保存 mode 与有序 chunk IDs，link entry 保存内部符号链接目标。native 每段至多 64 条记录或约 1MiB，单条记录单独成段。文件使用 256KiB–4MiB Gear CDC，view 每条 message 独立寻址。v1 的有序 chunk 数组同时支持已有固定块和当前可变块。[对象类型](../../src/types.ts) · [分段写入](../../src/image.ts) · [CDC](../../src/storage/objects/chunks.ts)

工作区 policy manifest 为路径记录 keep/rebuild/reference/omit、规则来源、逻辑/物理分配、外部资产指纹及缓存重建契约。显式 srt rebuild 验证输入锁与产物，store fsck/unlock 提供 SIGKILL 后的锁恢复。当前引擎的文件、会话、IPC 和存储复杂度统一记录在流式设计中。[工作区策略](../WORKSPACE-POLICY.md) · [流式引擎](../STREAMING-ENGINE.md)

root、tree、file 使用 canonical JSON 保证元数据编码稳定。view 的 system sections、tool schema 和消息直接按插入顺序编码，保留请求组装中的语义顺序。相同 checkpoint 再次保存到同一 ref 时，内容相同则复用已有 image ID。[编码与去重](../../src/store.ts) · [保存实现](../../src/image.ts) · [顺序回归](../../test/view.test.ts)

### 原生记录与通用 view

native 槽位保存源系统全量 JSONL 记录，包括 Pi 分支、compaction、custom entry，以及 DSH surface、todo 和执行事件。凭据擦除和路径映射是捕获及恢复中可追踪的变换。有效 view 保存当前请求历史，跨 Harness 导入从该视图生成目标原生会话。[Pi 报告](pi-migration.md) · [DSH 报告](dsh-migration.md)

这个双表示保留上游对原生状态的解释权，同时给异构转换一个小的共享接口。工具实现由目标 runtime 注册，源工具声明、历史调用和结果在镜像中保留可供验证的对应关系。`recovery.json` 记录导入变换、资源根映射和恢复入口。[转换实现](../../src/migration/conversion/stream.ts) · [恢复描述](../../src/image.ts)

## 增量同步与版本发布

`sync` 遍历 image root 的可达图，包含 workspace、resources、Git、native segments、view 和 parent image。目标已有的对象会读取并校验，缺失对象通过 `put()` 写入。所有对象完整后才发布 ref，因此一个 ref 始终指向已验证的完整图。[Reachability 与 sync](../../src/store.ts)

对象写入采用临时文件和 hard link，只有完整对象才出现在最终 hash 路径。命名 ref 的发布持有排他 lock，在检查 expected ID 后用 rename 替换 ref。save 和 sync 在操作开始时读取 expected ref，过期发布返回并发冲突。已经写入的不可变对象可在重试中复用。[原子对象与 ref 发布](../../src/store.ts)

`parent` 记录会话版本，`fork` 记录新的 branch identity。新的 image root 可以引用旧 native 前缀、旧消息、未变化的文件块和目录树。传输成本由目标缺少的可达对象字节决定，捕获和验证仍需要读取源状态及已有对象。[Fork 和保存](../../src/image.ts)

### 4 MiB 工作负载实测

以下是 2026-11-13 的原型测量，环境为 macOS x64、Bun 1.4.4。每个 Harness 使用真实两轮会话、历史 reasoning/tool 记录、实际文件工具和一个 4 MiB 随机文件，推理响应由回环 scripted provider 提供。表中数值是对象传输字节数。

| 版本变化 | Pi | DSH |
| --- | ---: | ---: |
| 初始自包含镜像 | 4,207,286 | 4,213,276 |
| 相同 checkpoint 再次同步 | 0 | 0 |
| 新增一轮 | 11,211 | 22,461 |
| 再新增一轮 | 13,429 | 27,805 |
| 4 MiB 文件单字节编辑 | 1,051,314 | 1,051,166 |

同一工作负载的捕获时间为 204–356 ms，同步时间为 54–98 ms。单字节编辑触发一个 1 MiB chunk 及其引用元数据更新。零 token 表示迁移阶段的模型调用量，捕获阶段执行日志解析、文件读取、擦除和散列，sync 执行对象检查与复制。[块大小实现](../../src/tree.ts) · [对象传输计数](../../src/store.ts)

## 跨设备路径重定位

镜像记录源 `cwd` 与可选 `resourceRoot`。恢复后 workspace 固定为 `<into>/workspace`，独立资源根为 `<into>/resources`，源资源与源工作区相同时两者合并到新工作区。映射按源路径长度排序，在一次替换中处理，避免较短路径先覆盖较长路径和映射结果反复替换。[映射实现](../../src/paths.ts)

原生 JSON 的字符串和 view 在恢复前递归映射。`arguments` 是 JSON 字符串时，先解析内部值，再应用映射，覆盖 DSH 参数中 escaped slash 的路径表示。资源和 Git 文本恢复时应用根路径映射。工作区捕获内容及文件 mode 一并恢复，可执行工具通过新 cwd 访问这些文件。[重定位实现](../../src/paths.ts) · [树恢复](../../src/tree.ts)

DSH 的 backend 路径按目标 cwd 重新计算 `projectKey` 和编码后的 session ID。Pi 恢复到显式 session 文件路径，并在 `recovery.json` 中提供入口。fork 以新的 session identity 恢复，后续写入属于独立工作区。[Native 布局](../../src/image.ts)

### Git 工作区也是继续执行的状态

工作区根自身为 Git 仓库时，捕获 tracked 与非忽略 untracked 文件。Git tree 另存 HEAD、index、objects、refs、reflogs、active hooks 和经过认证配置擦除的 config。linked worktree 将 common Git metadata 与该 worktree 的 HEAD/index 合并，恢复为目标独立 `.git`。[Git 捕获](../../src/tree.ts)

验证同时检查提交位置、staged/untracked 状态、实际 commit hook 执行，以及 linked worktree 恢复后的独立分支。Git 查询显式关闭 fsmonitor，凭据处理移除 credential section、认证 header、ssh command 和 URL 中的认证部分。Git binary objects 保持原字节，捕获范围需要与项目的数据归属一致。[Git 回归](../../test/core.test.ts) · [Git 配置擦除](../../src/tree.ts)

## 跨 Harness 的确定性转换

### Pi → DSH

Pi 投影提供有效历史与 `effectiveSystem`。Agent Capsule 将系统更新折叠为当前文本，把 Pi `toolCall.arguments` 对象编码为 DSH JSON 字符串，将 thinking 文本映射为 reasoning，并构造 turn/step/tool 生命周期。每个 tool result 必须匹配 pending call，全部完成后关闭 step，最后关闭 turn。[转换代码](../../src/migration/conversion/stream.ts)

`piReplayState()` 同时将源 assistant 的 provider-native metadata 投影到 DSH `source.replayState`，使用官方 `pi-ai` v2 envelope。response 层携带已有 API、provider/model、stop reason、response identity 和 thinking effort，blocks 层与正文索引对齐，保留已有 text/thinking/thought signature、namespace 和 redacted 标记。DSH adapter 验证 envelope 后重组 Pi assistant。[Agent Capsule 投影](../../src/migration/conversion/stream.ts) · [DSH envelope 契约](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm-pi-ai/src/replay.ts)

这一层关系直接影响请求等价性。DSH 在没有可用 replay state 时，将历史 API 标记为 `dsh-foreign`，因此正文中保留的 reasoning 会经过 provider-neutral 序列化。严格检查最终 HTTP 中的 `reasoning_content` 能发现这种变化，并推动 content 与 native metadata 一起迁移。源签名沿用已有值，目标 adapter/provider 校验 replay 适用性，prefix-bound 协议还要执行自己的上下文散列规则。[DSH 历史重建](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm-pi-ai/src/replay.ts#L165) · [Prefix binding](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm-pi-ai/src/prefix-binding.ts)

### DSH → Pi

DSH 通过 upstream `deriveMessages()`、`toolHistory()` 和 `toPiContext()` 提供 Pi 风格消息。Agent Capsule 创建 v3 header，再按顺序生成带 `id/parentId` 的 message entries，补齐 assistant 的 usage、stopReason、api/provider/model 等元数据。目标 Pi 使用自己的 SessionManager 和 AgentSession 继续组装请求。[Worker](../../src/worker.ts) · [Pi 导入](../../src/migration/conversion/stream.ts)

### 历史与目标执行环境的衔接

目标工具 registry 提供实际可执行能力。受测的 `project_io` 在两边保持相同名称和 write/append 语义，迁移后调用目标工具继续修改同一逻辑文件。目标 system/tool loadout 通过原生下一轮组装，变换报告保存在 `recovery.json.changes`。源 provider 的 native replay 数据随原始镜像保留，跨 Harness 导入记录自己进行的确定性转换。[Runtime 注册](../../test/runtime-runner.ts) · [导入报告](../../src/migration/conversion/stream.ts)

## 恢复发布与基础完整性

`load` 在目标目录出现前验证全图。校验覆盖 hash、版本、对象类型、重复 tree name、非法 path component 和 mode。恢复先写普通文件，再建立内部符号链接，逐路径组件展开链接检查，阻止通过祖先链接与 `..` 逃逸。staging 与目标同父，完整写入 session、view 和 recovery 后原子 rename。[图校验](../../src/store.ts) · [链接边界](../../src/paths.ts) · [发布事务](../../src/image.ts)

凭据文件和环境文件按规则排除，文本和 JSON 中常见 key、Bearer token、私钥及认证字段会被擦除。镜像记录 `redactions.count` 和 `excluded` 清单，目标通过自身正常认证配置接入模型。恢复目录中的状态和描述文件以受限权限创建。[擦除规则](../../src/paths.ts) · [资源捕获](../../src/tree.ts)

## 已执行的验证矩阵

2026-11-13 的原型验证使用 Pi `90ed3e3` 与 DSH `39163dd`。macOS 完整套件 29 项测试、104 个断言通过，TypeScript 检查通过。Linux x64 核心与 view 套件 21 项测试、53 个断言通过，并实际加载了 macOS 创建的合成会话镜像。[集成测试](../../test/integration.test.ts) · [核心测试](../../test/core.test.ts) · [View 顺序测试](../../test/view.test.ts)

| 层面 | 操作与观察 | 证据范围 |
| --- | --- | --- |
| Pi → Pi | 标准和 compaction 会话恢复后继续 | 完整 HTTP body 经路径映射后相等，文件工具执行 |
| DSH → DSH | 标准和 surface replacement 会话恢复后继续 | 官方 llm-pi-ai adapter 的完整 HTTP body 相等，文件工具执行 |
| Pi ↔ DSH | native 导入后通过目标 loop 继续 | 两方向本地 provider 测试通过 |
| Pi ↔ DSH 真实模型 | 每方向源 4 次请求、目标 2 次请求 | `deepseek-flash` 正确续写目标文件，thinking disabled |
| macOS → Linux | 拷贝对象库，在 Linux CLI load | cwd 指向新目录，文件内容一致 |
| 同步与并发 | 重复 sync、watch、过期 ref 发布 | 重复 0 bytes，checkpoint 版本推进，过期发布被拒绝 |
| 文件系统 | 损坏对象、越界路径、符号链接、Git/worktree | 核心回归通过 |

真实模型试验的源会话内容是 `first\nsecond\n`，目标调用文件工具追加 `continued\n`。这些请求发生在业务会话阶段。模型试验与本地 provider 的 HTTP body 等价测试各自保留独立的验收目的，便于同时检查历史组装和实际任务续用。[运行时 fixture](../../test/runtime-runner.ts)

## Context-Bench 的业务轨迹验证

Agent Capsule 的二十题基准从固定 Letta Context-Bench 题库选出难度两端，在 Pi → Pi、DSH → DSH、Pi → DSH、DSH → Pi 四条路径复用同一任务。每个源会话先执行调查 turn，实际读取数据并写 `notes.txt`，在答案文件产生前建立 checkpoint。随后分别继续源会话和迁移后的目标会话，独立记录任务答案。[基准入口](../../benchmark/README.md) · [运行器](../../benchmark/run.ts)

同构路径比较迁移后第一轮完整 HTTP payload，deterministic replay 模式还比较完整续写请求序列。异构路径对全部 user/assistant/tool 消息提取 role、content、`reasoning_content`、tool result ID，以及解析后的 tool call 参数，在目标请求中检查源业务轨迹按原顺序保留。同时校验原始数据文件散列和目标工具写入，确保历史、环境和可执行能力都进入验证。[严格轨迹比较](../../benchmark/run.ts)

Live 模式由真实模型在源和目标继续任务，任务准确率使用答案文件与上游 ground truth 的 normalized exact match。ground truth 仅由协调器评分，运行时 job 提供任务和初始调查文件。迁移正确性、源会话答题正确性和恢复后答题正确性分别记录，结果文件保留每题每路径的检查项。[基准评分与结果格式](../../benchmark/run.ts) · [会话任务](../../benchmark/runtime-scenario.ts)

2026-11-15 的严格 replay 与 live 矩阵各有 80/80 条迁移检查通过。原地续写答案精确匹配为 34/40，恢复后为 71/80。题048达到最初24次请求预算后，以128次预算完整重跑一次，原尝试及新实现 revision 一并保留。最终实现还通过36项回归、130个断言及TypeScript检查。[Replay结果](../../benchmark/results/replay.json) · [Live结果](../../benchmark/results/live.json) · [选择、评分与重跑规则](../../benchmark/README.md)

## 运行 Agent Capsule

一个命令完成捕获、缺失对象传输和目标原生导入。目标存储及恢复目录可以位于另一设备提供的挂载目录中。

```sh
bun run cap migrate \
  --harness pi --runtime /path/to/pi \
  --session /path/to/session.jsonl \
  --workspace /path/to/project --resources /path/to/resources \
  --store /path/to/local-images --to /mounted/target/images \
  --into /mounted/target/continued --target dsh
```

持续同步按已落盘 checkpoint 建立版本，命名 ref 供目标选择最新镜像。

```sh
bun run cap sync \
  --harness pi --runtime /path/to/pi \
  --session /path/to/session.jsonl --workspace /path/to/project \
  --resources /path/to/resources \
  --store /path/to/local-images --to /mounted/target/images \
  --ref paper-agent --watch --interval 1000
```

运行前按 README 准备固定 runtime，并在源会话完成 idle/flush 后开始捕获。恢复后的 `recovery.json` 提供 native session、工作区、映射与导入动作，接续执行使用目标 Harness 的正常入口。[使用说明](../../README.md)
