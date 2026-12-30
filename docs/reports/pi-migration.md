# Pi 上的 Agent Migration

## 从下一轮请求定义迁移

Agent Capsule 将 Pi 会话捕获成 agent image，在新工作区恢复，并通过 Pi 自己的会话管理器继续执行。迁移的判断点位于下一轮 HTTP 请求边界，比较系统指令、当前工具声明、有效消息历史和资源注入，同时验证工具在新目录执行。本文分析 Pi `1.5.2`，固定提交 `90ed3e3b14b58c48193a467e4d5af035570ce56d`。Agent Capsule 的捕获与恢复路径由本地解析、文件操作和散列构成。[Pi 源码基线](https://github.com/earendil-works/pi/tree/90ed3e3b14b58c48193a467e4d5af035570ce56d) · [捕获 worker](../../src/worker.ts) · [镜像生命周期](../../src/image.ts)

![Pi 会话树、有效视图和恢复后的请求管线](assets/pi-pipeline.png)

## 会话内的原生命令入口

发行包通过Pi的`pi.extensions`加载预构建入口，`registerCommand('go')`接入正常slash分发。保存先等待idle并核验待处理消息，再读取当前SessionManager树、leaf、有效模型历史和活跃工具。恢复调用`ctx.switchSession()`，由AgentSessionRuntime重建工作区绑定的资源与文件工具。`fork`从当前预热会话捕获后产生新身份，分支引用通过比较后交换发布。安装与命令链路已在隔离配置中分别使用Node和Bun宿主实测。[Pi集成实现](../../integrations/pi/index.ts) · [安装与命令](../../integrations/pi/README.md) · [原生安装验收runner](../../test/pi-install-runner.ts)

## Pi 会话的三种状态

### 磁盘上的追加树

Pi 的 v3 JSONL 首行是 session header，包含 `id`、`cwd` 和版本。后续 entry 用 `id` 与 `parentId` 建立树，分支共享已有前缀。`SessionManager` 在追加 entry 的同时维护当前 leaf，由当前 leaf 向父节点追溯形成有效分支。默认会话目录由绝对工作目录编码，显式传入 session 文件路径可以直接选择恢复后的会话。[SessionManager](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/session-manager.ts#L992)

下例省略时间和内容，展示三条 message entry 形成的两个分支。

```json
{"type":"session","version":3,"id":"research","cwd":"/work/paper"}
{"type":"message","id":"u1","parentId":null,"message":{"role":"user"}}
{"type":"message","id":"a1","parentId":"u1","message":{"role":"assistant"}}
{"type":"message","id":"a2","parentId":"u1","message":{"role":"assistant"}}
```

会话里还包含 `compaction`、`branch_summary`、`model_change`、`thinking_level_change`、扩展的 `custom` 和影响上下文的 `context_edit`。这些 entry 各有投影语义。`custom` 可保存扩展状态，`custom_message` 可以贡献模型消息，`context_edit` 可以修改或隐藏目标 contribution。Agent Capsule 保存全部原生记录，派生视图交给上游 `buildSessionContext()` 和 `convertToLlm()` 解释。[Pi 投影实现](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/session-manager.ts#L544) · [消息转换](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/messages.ts)

### 当前有效的模型视图

`buildSessionContext(entries, leafId)` 选择分支并应用 compaction。压缩记录中的摘要和 `firstKeptEntryId` 决定下一轮使用的历史，完整旧树仍可用于恢复、分支与溯源。Agent Capsule 通过 `getCurrentSystemMessage()` 和 `getSystemMessageText()` 折叠系统更新，额外保存 `effectiveSystem`。跨 Harness 导入可直接使用已经生效的系统文本。[Pi compaction 写入](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/session-manager.ts#L1279) · [Agent Capsule worker](../../src/worker.ts)

有效 view 在镜像中按 header、逐条 message 和 model 分别存储。结构元数据使用 canonical JSON，view 保留 JSON 原始插入顺序。Pi 的系统 section 会按顺序组装，工具参数 schema 也有可观察的属性顺序，保存时排序会改变最终请求。专门的回归用 `zeta` 在 `alpha` 前的 section 序列验证这一点。[保存逻辑](../../src/image.ts) · [顺序回归](../../test/view.test.ts)

### 下一轮运行时的组装

`createAgentSession()` 连接 `SessionManager`、resource loader、model runtime 和 `AgentSession`。`_rebuildSystemPrompt()` 加载基础系统指令、AGENTS 文件、skills、工具说明和追加片段。`_preparePromptAndToolLoadout()` 比较当前声明与历史声明，形成需要写入的 system/tool update。扩展的 `before_agent_start` 和 `context` 也能影响本轮。[Pi AgentSession](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/agent-session.ts#L1796)

Agent loop 继续执行 context transform、消息转换和 provider normalization。OpenAI completions provider 的 `buildParams()` 形成 HTTP body，`onPayload` 位于发送前。Agent Capsule 的集成验证使用本地 HTTP SSE 接收端，观察真实 provider 发送的完整 body，接着让原生 loop 处理工具调用和结果。[Pi agent loop](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/agent/src/agent-loop.ts) · [Provider HTTP 边界](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/ai/src/api/openai-completions.ts#L367)

## 捕获事务与资源闭包

一次 `save` 包含以下顺序。

1. 记录源文件描述符和路径状态，建立磁盘记录索引。
2. 在 Pi 源码的模块解析环境启动 worker，验证 v3 格式和完整结尾行。
3. 投影选定分支，要求最后一个会话消息处于已完成的 assistant checkpoint。
4. 擦除匹配的凭据，分段保存原生日志，按消息保存 view。
5. 快照工作区、选定 resources 和 Git 状态。
6. 比较 size、mtime、ctime、inode 与 device，确认捕获期间持久日志保持一致。
7. 验证可达对象后，以 compare-and-swap 发布命名 ref。

worker 使用 `--no-install` 和 `--tsconfig-override`，通过固定源码调用本地投影逻辑，并将 `fetch` 替换为拒绝网络访问的实现。捕获前由调用方等待 session idle/flush，避免在工具尚在写文件时混合读取不同阶段的状态。[进程入口](../../src/adapter.ts) · [检查点校验](../../src/worker.ts) · [保存事务](../../src/image.ts)

当前 CLI 通过 SQLite 索引逐条重放上游投影器，worker 返回 spool 描述符。原生日志、派生消息和恢复的 view 按记录处理。原生扩展直接传递 SessionManager 的记录迭代器，沿用当前 Harness 的内存视图。64MiB 单记录/有效 header 准入、v1 兼容读取和索引空间的计量见流式引擎报告。[磁盘投影](../../src/session-projector.ts) · [流式设计](../STREAMING-ENGINE.md)

Pi 的资源来源影响恢复后的请求。AGENTS 可以来自 cwd 的祖先目录，skills 可以来自项目或 agentDir，扩展可以读取自己的 memory 文件。`--resources` 明确选择需要随镜像带走的资源根，身份认证通过目标 Pi 的正常配置提供。集成 fixture 使用隔离 loader，实际读取恢复后的 `AGENTS.md`、`SKILL.md` 和 `memory.txt`，使资源来源可追踪。[Pi resource loader](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/resource-loader.ts) · [真实运行时 fixture](../../test/runtime-runner.ts)

## 恢复、历史分支与 fork

### 目标布局

`load` 先检查镜像全图的 SHA-256、格式、树条目和文件模式，在全新目标的同级 staging 目录恢复。文件和安全符号链接完成后，写入 native session、`view.json`、`recovery.json`，最后用 rename 发布整个目录。会话内容和资源文本中的源根路径映射到新根，工作区文件使用已捕获的内容。[恢复实现](../../src/image.ts) · [文件树恢复](../../src/tree.ts)

```text
restored/
  workspace/       工作文件及可选 .git
  resources/       选定的 skills、memory、配置资源
  state/ID.jsonl   Pi 原生会话
  view.json        当前有效视图
  recovery.json    恢复入口、映射、擦除报告
```

同构恢复从完整原生日志重建会话。进入 `recovery.json` 中的工作区后，用 `pi --session` 指向记录的 native session 路径。Pi 随后执行自己的系统提示和工具组装流程。[CLI 使用](../../README.md)

### 选定 leaf 的持久表示

Pi 的 `branch()` 可以先改变内存 leaf，尚未追加时需要调用者显式提供选择。`save --leaf ENTRY_ID` 把选定 leaf 写进镜像。恢复时在全树末尾增加一个 `custom` marker，其 `parentId` 指向该 leaf。Pi 重新打开文件后选中该路径，marker 本身按原生 custom 规则处理。全树和其他分支仍保存在文件里。[Pi branch](https://github.com/earendil-works/pi/blob/90ed3e3b14b58c48193a467e4d5af035570ce56d/packages/coding-agent/src/core/session-manager.ts#L1597) · [leaf 恢复](../../src/image.ts)

可选 `--view FILE` 接收运行时导出的 `{ messages, ... }`，用于补充当前有效投影。该文件随镜像进入 `view.json`，由运行时集成消费。捕获者需要将 view、leaf 和持久日志对应到同一个 checkpoint。[捕获选项](../../src/image.ts)

### fork 的共享与独立性

`fork` 建立新的镜像根，记录 parent 和随机 branch identity，复用已有 native、view、workspace 等不可变对象。`load` 以 branch identity 作为新 session ID。新工作区随后演进，父镜像的对象和父工作区保持独立。[fork 实现](../../src/image.ts) · [分支续用验证](../../test/integration.test.ts)

## 工具轨迹与跨 Harness 投影

Pi assistant 的 `toolCall.arguments` 是对象，工具结果用 `role: toolResult`、`toolCallId`、`toolName` 和 `isError` 表示。导入 DSH 时，Agent Capsule 把参数编码为 DSH 的 JSON 字符串，保持调用 ID 与结果配对，thinking 文本转换为 reasoning block。源镜像保留完整 Pi 原生记录，导入动作写进 `recovery.json.changes`。[转换代码](../../src/migration/conversion/stream.ts)

### Native replay metadata 的双层投影

Pi 的 assistant 还携带 `api`、provider/model、response identity 和 block 级 replay metadata。DSH 的 `llm-pi-ai` adapter 使用这些字段恢复 provider-native 历史。Agent Capsule 将源消息已经提供的元数据投影到 `source.replayState`，采用上游 `pi-ai` v2 envelope，并使 metadata blocks 与转换后的 content blocks 按索引对齐。[Agent Capsule piReplayState](../../src/migration/conversion/stream.ts) · [DSH replay.ts](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm-pi-ai/src/replay.ts)

| 层级 | 从 Pi 保留的字段 | 目标 DSH 表达 |
| --- | --- | --- |
| Response identity | `api`、`provider`、`model`、`stopReason` | `replayState.response`，kind 为 `pi-ai`，version 为 2 |
| 可选 response metadata | `responseModel`、`responseId`、`providerThinkingLevel` | 源值为字符串时保留 |
| Text block | `textSignature` | 与 `text` content 对齐的 replay block |
| Thinking block | `thinkingSignature`、`redacted` | 与 `reasoning` content 对齐的 replay block |
| Tool call block | `thoughtSignature`、`namespace` | 与 `tool-call` content 对齐的 replay block |

DSH 的 `toPiAssistant()` 验证 envelope 版本、source identity、block 数量和类型，然后重组 Pi assistant。缺少可用 replay state 时，上游采用 `api: dsh-foreign` 的 provider-neutral 历史，后续 provider 对 reasoning 的序列化随之变化。因此，下一轮验证同时检查实际 HTTP 中的 `reasoning_content`、工具调用参数与结果，追踪 native metadata 对业务历史的影响。[DSH 历史重建](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm-pi-ai/src/replay.ts#L165) · [业务轨迹比较](../../benchmark/run.ts)

签名字段沿用源值，目标 adapter 和 provider 决定其适用性。DSH 的 Anthropic prefix binding 还使用请求上下文散列验证 signed thinking，Agent Capsule 的 Pi 导入仅投影源消息的已有 metadata，前缀判断由该 adapter 执行。[DSH prefix binding](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm-pi-ai/src/prefix-binding.ts)

目标 Harness 在下一轮提供当前可执行工具及其 schema。测试用同一个 `project_io` 语义分别通过 Pi custom tool 和 DSH tool registry 注册，迁移后真正修改目标工作区文件。保持历史轨迹的同时，工具实现与目标 cwd 一起重建。[工具注册与执行](../../test/runtime-runner.ts)

## 验证方法与结果

2026-11-13 的原型验收使用真实 Pi SDK、AgentSession、SessionManager 和 OpenAI completions provider。provider 的推理响应由本地 SSE fixture 提供，真实 harness loop 负责读取指令、生成请求、执行工具并持久化。用例先写入两轮历史，保存 checkpoint，分别在源目录和新目录输入同一续写指令。[集成验证入口](../../test/integration.test.ts)

| 验证对象 | 比较或执行方式 | 原型结果 |
| --- | --- | --- |
| 标准历史 | workspace/resources 根路径映射后比较完整下一轮 HTTP body | 相等 |
| Compaction | 上游 `appendCompaction()` 后重复相同比较 | 相等 |
| 历史 leaf | 捕获指定 leaf，恢复后再次使用原生 projection | 有效 view 相等，全树保留 |
| Fork | 新 identity 的会话继续调用文件工具 | 成功，父工作区独立 |
| Pi → DSH | 实际目标 loop 读取转换后历史并执行工具 | 本地 provider 验证通过 |
| Pi → DSH 真实模型 | `deepseek-flash`，源 4 次请求、目标 2 次请求 | 文件由 `first\nsecond\n` 续写为 `first\nsecond\ncontinued\n` |

2026-11-13 的 4 MiB 工作文件测量中，Pi 首次同步传输 4,207,286 bytes，新增两轮分别为 11,211 和 13,429 bytes，相同 checkpoint 的重复同步为 0 bytes。该测量使用真实 Pi 会话和本地 scripted provider，迁移阶段执行本地系统操作。镜像分段与传输机制见跨平台报告。[分段保存](../../src/image.ts) · [对象同步](../../src/store.ts) · [跨平台报告](cross-platform-migration.md)

## 复现入口

2026-11-15 的二十题 Letta Context-Bench 验证中，Pi → Pi 与 Pi → DSH 各 20 条迁移路径通过。检查覆盖完整下一轮请求或业务轨迹、数据文件 hash 与目标工具写入。相应原题答案精确匹配分别为 17/20 和 18/20，逐题结果包含原地 baseline 和原始答案。[基准方法](../../benchmark/README.md) · [真实模型结果](../../benchmark/results/live.json)

准备固定 Pi 源码及其依赖、模型目录数据后，从 Agent Capsule checkout 运行。与本报告对应的测试为 `pi real runtime`、`Pi branches and continuous sync` 和 `cross-harness deterministic imports`。`CAPSULE_PI_RUNTIME` 与 `CAPSULE_DSH_RUNTIME` 指定受测源码目录。

```sh
bun install
bun run check
CAPSULE_PI_RUNTIME=/path/to/pi \
CAPSULE_DSH_RUNTIME=/path/to/deepseek-harness \
bun run test
```

日常捕获与恢复使用产品主入口。

```sh
bun run cap save \
  --harness pi --runtime /path/to/pi \
  --session /path/to/session.jsonl \
  --workspace /path/to/project --resources /path/to/resources \
  --store /path/to/images --ref paper-agent

bun run cap load paper-agent \
  --store /path/to/images --into /path/to/restored
```
