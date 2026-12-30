# DeepSeek Harness 上的 Agent Migration

## 从事件日志恢复可继续执行的 agent

DeepSeek Harness 将对话、工具执行、系统提示和插件状态写入事件日志，同时通过 surface 表达当前有效的模型历史。Agent Capsule 捕获这两层状态，迁移工作区与资源，再以 DSH 的原生 backend 和 Agent loop 继续运行。本文固定 DSH `0.2.2-rc.3` 源码提交 `39163dd30f703a79079e2d2446545cff3c453738`，描述公开实现与已执行的原型验证。[DSH 基线](https://github.com/deepseek-ai/deepseek-harness/tree/39163dd30f703a79079e2d2446545cff3c453738) · [Agent Capsule worker](../../src/worker.ts)

![DSH 的原生日志、surface 与下一轮请求](assets/dsh-pipeline.png)

## 原生Bundle与命令生命周期

发行包声明`dsh.bundle.patch`，DSH的plugin add安装后自动选入Cordis patch，并注册`/cap`命令。保存运行在`agent.runMaintenance()`内，等待持久化flush后通过sessionPersistence读取稳定日志，再用原生Session生成请求投影。加载通过Agent factory与接收端preset机制创建新的活跃会话，并向用户返回Sessions中的会话ID。宿主服务保持外部依赖，发行入口内嵌固定版本的请求投影代码。原生包安装、命令与下一轮system/messages/tools检查均在srt隔离配置中实测。[DSH集成实现](../../integrations/dsh/index.ts) · [安装与命令](../../integrations/dsh/README.md) · [原生安装验收runner](../../test/dsh-native-runner.ts)

## DSH 状态的结构

### Event log 与 surface

DSH Session 的原始 log 按 `seq` 记录事件，事件携带 `type`、`time`、`data`，并可带 `surfaceOp` 与来源引用。`user/message`、`assistant/message`、`system/message` 和 `tool/result` 可以贡献当前对话 surface。`turn/start`、`step/start`、`tool/call`、`step/end`、`turn/end` 同时提供执行生命周期。[Session](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/core/session/src/index.ts)

surface 支持 append 和 replace。一次 compaction 可以将一段旧消息替换为摘要，同时通过 `sourceEventSeqs` 标明来源。旧事件仍存在原始 log，`Session.deriveMessages()` 应用 surface 和插件消息投影，得到当前请求所需的历史。Agent Capsule 通过 DSH 原生 API 执行这一过程。[Surface](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/core/session/src/surface.ts) · [deriveMessages](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/core/session/src/index.ts#L1079)

下例展示数据的逻辑形态，省略严格格式要求的内部字段。真正导入和捕获使用原生 scanner 校验完整生命周期。

```text
Session header v4
  turn/start
    step/start
      system/message
      user/message
      request/header + request/context
      assistant/message → tool-call
      tool/call
      tool/result → tool message
    step/end
    step/start
      assistant/message → final text
    step/end
  turn/end
```

### Request header 与 tool history

`Agent.buildRequest()` 将 provider/model 和当前 tool schema 写入 `request/header`，将 context window 与 `systemPromptUpdate` 等设置写入 `request/context`。下一次请求读取 `deriveMessages()` 和 `toolHistory()`，再交给 provider adapter。工具声明、历史调用和当前可执行实现分别通过对应的 DSH service 参与组装。[请求构造](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/core/agent-loop/src/agent.ts#L662) · [历史投影](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/core/session/src/index.ts#L1007)

系统提示由 registry 中按 order/name 排序的 section 构成，section 可以是运行时函数。请求前重新求值的工作目录、技能资源、项目约定和当前工具状态会与已持久化的历史共同影响 body。Agent Capsule 的资源捕获范围需要覆盖相应的指令、skills、memory 文件与配置。[SystemPrompt registry](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/core/system-prompt/src/index.ts)

### 插件持久状态

`todo/write` 等事件提供可由插件 fold 的状态。原生日志槽位保留这些事件，同构恢复时由目标 DSH 对应插件继续解释。通用 view 通过 upstream `toPiContext()` 派生当前模型历史，包含 tool history 所需信息。依赖插件投影的事件需要在捕获环境中有对应解释器，worker 使用原生接口返回其实际校验结果。[Agent Capsule worker](../../src/worker.ts) · [DSH toPiContext](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm-pi-ai/src/context.ts)

## JSONL backend 与路径绑定

当前 DSH 逻辑格式为 v4，JSONL backend 将会话放在以下布局，压缩方式由 backend 配置决定。

```text
backend-root/
  <projectKey(cwd)>/
    <encodedSessionId>/
      session.v4.jsonl
      # 或 session.v4.jsonl.zstd
```

`projectKey` 将绝对 cwd 编码成可读的安全目录片段并截断，session ID 独立编码。字符转义采用 UTF-16 code unit，`.` 和 `..` 等特殊 ID 需要安全编码。跨机器恢复时，目录名与新 cwd 一起重算，header 和历史中的旧根路径也随之重定位。[原生路径格式](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/session/session-persistence-jsonl/src/format.ts#L199) · [恢复路径](../../src/image.ts)

Agent Capsule 可读取明文及 `.zstd` 会话。worker 先解压为 JSONL，再通过 `SessionLogScanner` 的 strict 模式检查 framing 和原生状态关系。镜像保存完整 JSONL 行的分段对象，隔离恢复时输出明文 v4，桌面接力通过 DSH 插件登记并生成原生分帧压缩会话。集成测试额外构造连续两个 zstd frame，确认压缩捕获产生与明文相同的镜像。[Scanner](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/session/session-persistence-jsonl/src/format.ts#L386) · [捕获实现](../../src/worker.ts) · [压缩测试](../../test/integration.test.ts)

## 持久 checkpoint 的建立

DSH 的 Agent idle 和持久 backend flush 分别表达计算状态与落盘状态。原型 fixture 先等待 `agent.whenIdle()`，再 await `AgentHandle.dispose()` 和根 context disposal，确保最终事件被 backend 写出。捕获 worker 还检查最后一个 turn boundary 已经是 `turn/end`，保存过程末尾再次确认源文件字节保持一致。[Backend flush](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/session/session-persistence-jsonl/src/index.ts#L505) · [fixture 生命周期](../../test/runtime-runner.ts) · [捕获检查](../../src/worker.ts)

`sync --watch` 以持久 session 文件的 size/mtime 变化触发捕获。遇到尚未完成的 turn，worker 返回检查点错误，watch 按 interval 重试。一次成功捕获记录对应的 checkpoint，完成对象传输后发布目标 ref。工作文件与会话保持在调用方选定的 durable 边界上。[Watch 实现](../../src/cli.ts)

## 原生保存与同构恢复

`save` 用 native log 保存 Session 事件及插件扩展，用 view 保存下一轮对话所需的有效历史。DSH worker 按以下顺序建立派生视图。

```text
JSONL / zstd
  → releasedV4SessionFormatCodec + disk-backed event index
  → SurfaceManager + native admission checks
  → current request header/context + ordered effective messages
  → toPiContext(..., systemPromptUpdate === "in-history")
```

`in-history` 标记决定系统提示更新如何映射到 Pi 风格 context，保留该设置可让有效视图遵循原 provider 的历史更新语义。原生日志中的 `session/end-seed` 等信息继续随镜像保存。[Worker](../../src/worker.ts) · [DSH Session 初始化](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/core/session/src/index.ts)

当前 CLI 的 zstd 解码、磁盘事件索引、原生日志和派生消息采用逐条管线，worker 通过小型描述符交付 spool。原生插件使用记录迭代器保存，恢复激活阶段向 DSH Agent API 提供其所需的事件数组。新捕获的单记录与有效 header 准入、v1 兼容和元数据空间分开计量。[流式引擎](../STREAMING-ENGINE.md) · [会话投影](../../src/session-projector.ts)

`load` 验证完整可达图，恢复 workspace、resources 和原生日志，并生成 `recovery.json`。使用 `--isolated-state` 的目标 backend 指向恢复后的 `state/`，通过记录的 session ID 调用 DSH `agents.resume()`。fork 时使用新 identity，源镜像的事件内容仍由共享对象提供。[恢复实现](../../src/image.ts) · [原生 resume 调用](../../test/runtime-runner.ts)

## 工具调用配对与异构导入

DSH assistant 的工具块形态为 `type: tool-call`，`arguments` 是 JSON 字符串。`tool/call` 记录执行，`tool/result.data.message` 使用 `role: tool` 和 `toolCallId`。官方 `toPiContext()` 根据消息与 tool history 转成 Pi 的 `toolCall` 对象参数和 `toolResult` 消息。[DSH context 转换](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm-pi-ai/src/context.ts)

Pi → DSH 导入需要构造符合 DSH reader 契约的 event 生命周期。Agent Capsule 生成 closed turn、正整数 step、匹配的 `tool/call` 和 `tool/result`，并在所有 pending calls 完成后关闭 step。`reasoning` 和文本分别映射，源 prompt section 先 fold 成 `effectiveSystem`。确定性合成的 message identity 和固定导入时间减少转换中的非内容变化。[转换实现](../../src/migration/conversion/stream.ts)

### Adapter-owned replay envelope

DSH 的 assistant source 可以携带 `replayState`。官方 `llm-pi-ai` v2 envelope 分为 response 级与 block 级，前者记录 `kind/version`、API、provider、requested model、stop reason，以及可选 response model、response ID 和 thinking effort。后者与正文按索引对齐，分别保存 text signature、thinking signature/redacted、tool thought signature/namespace。[DSH replay.ts](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm-pi-ai/src/replay.ts)

Agent Capsule 的 Pi → DSH 导入同步转换 content 和 envelope。`thinking` 正文进入 `reasoning`，对应 metadata block 也使用 `reasoning` tag。已有 `toolCall` 进入 `tool-call`，对应 metadata 保存其 signature 和 namespace。DSH 的 `toPiAssistant()` 验证版本、source provider/model、一一对齐的数量和 tag，随后将正文与 metadata 重新组合成 Pi assistant 交给 provider。[导入投影](../../src/migration/conversion/stream.ts) · [原生重组](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm-pi-ai/src/replay.ts#L193)

这个 envelope 影响最终请求。DSH 对缺少可用 replay state 的历史使用 `dsh-foreign` API 标记，provider-native reasoning 的后续序列化会发生变化。基准的严格业务轨迹检查因此覆盖每条 user/assistant/tool、工具参数、结果配对和 HTTP `reasoning_content`，同时保留同构完整 body 比较。[业务轨迹检查](../../benchmark/run.ts)

签名和 response metadata 由源已有字段提供，目标 adapter 处理原生 replay 有效性。Anthropic 的 signed thinking 另有 prefix binding，DSH 根据历史请求上下文散列决定保留的 replay 数据。捕获、导入及 adapter 各层的职责可以通过源镜像、`recovery.json` 和最终 HTTP body 追踪。[Prefix binding](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm-pi-ai/src/prefix-binding.ts) · [恢复描述](../../src/image.ts)

路径重定位会解析 `arguments` 中的嵌套 JSON，在值中替换 workspace/resources 根。只有参数值确实变化时才重新编码，其他参数原文本继续保存。这覆盖合法的 JSON escaped slash，工具继续在目标工作目录执行。[重定位逻辑](../../src/paths.ts)

## 从插件机制选择集成方式

Agent Capsule 采用外部 CLI 与本地源码 worker。DSH 原有 plugin registry 继续负责 Session、SystemPrompt、Tools、Agent loop、persistence 和 provider adapter，Agent Capsule 在 durable checkpoint 旁路读取日志。这个接口把迁移逻辑集中在独立工具中，同时重用上游 scanner 和 projection。[进程 adapter](../../src/adapter.ts) · [真实 DSH fixture](../../test/runtime-runner.ts)

工具能力在目标 runtime 通过正常 registry 注册。原型 `project_io` 在源会话执行 write、append，迁移后在目标工作区再次 append。DSH 与 Pi fixture 都读取同一组项目约定和 memory 文件，迁移验收可以追踪下一轮 prompt 的资源来源。[Runtime fixture](../../test/runtime-runner.ts)

## 请求级验收与结果

2026-11-13 的 DSH 同构验收使用真实 Cordis Context、Agent registry、Agent loop、JSONL persistence、SystemPrompt、Tools 和官方 `llm-pi-ai` adapter。其 OpenAI completions 请求到达本地 HTTP SSE provider，测试比较恢复前后的完整 body，只对 workspace/resources 根路径做显式映射。source 和 target 都继续执行了真实文件工具。[HTTP 集成测试](../../test/integration.test.ts)

| 场景 | 验证内容 | 原型结果 |
| --- | --- | --- |
| 标准会话 | 下一轮完整 HTTP body 与文件续写 | 路径映射后相等，续写成功 |
| Surface replacement | 当前有效历史与摘要来源被原生投影解释 | 下一轮 body 相等 |
| Todo 与 opaque event | 全量 native 记录随镜像保存 | 捕获与原生恢复通过 |
| 多帧 zstd | 两帧拼接压缩和明文使用同一捕获管线 | 镜像 ID 相同 |
| Fork | 新 session identity，独立工作目录 | 工具续用成功 |
| DSH → Pi 真实模型 | `deepseek-flash`，源 4 次请求、目标 2 次请求 | 正确追加 `continued\n` |

同构 HTTP payload 等价的证据对应受测的官方 `llm-pi-ai` adapter 和隔离资源配置。真实模型实验也经这条 adapter 链路执行。DSH 的 DeepSeek Messages adapter 具有自己的文件预处理、thinking replay 和 serialize 过程，使用该 adapter 的集成可沿同一最终请求边界建立验证。[DSH DeepSeek adapter](https://github.com/deepseek-ai/deepseek-harness/blob/39163dd30f703a79079e2d2446545cff3c453738/packages/llm/llm-deepseek/src/adapter.ts)

同日 4 MiB 工作负载下，DSH 首次同步 4,213,276 bytes，新增两轮分别 22,461 和 27,805 bytes，相同 checkpoint 重复同步为 0 bytes。执行本地 scripted provider 的实际会话生成这些 checkpoint，迁移本身执行本地散列、对象读取和写入。[CAS 同步](../../src/store.ts) · [跨平台报告](cross-platform-migration.md)

## 复现入口

2026-11-15 的二十题 Letta Context-Bench 验证中，DSH → DSH 与 DSH → Pi 各 20 条迁移路径通过。原题答案精确匹配均为 18/20。实测使用官方 llm-pi-ai adapter，DSH → DSH 的第一轮完整 HTTP payload 经根路径映射后相等，异构检查逐条业务消息和工具轨迹。题048的一次请求预算失败与重跑保留在结果中。[基准方法](../../benchmark/README.md) · [真实模型结果](../../benchmark/results/live.json)

在固定 DSH checkout 中运行 `bun install --ignore-scripts`，使用带 N-API 开发头的 Node 和 C 编译器构建上游 session-lock addon。

```sh
node --import tsx native/system/scripts/build.ts --host-addon-only
```

准备 Pi 数据后，从 Agent Capsule checkout 运行真实 harness 集成测试。

```sh
CAPSULE_PI_RUNTIME=/path/to/pi \
CAPSULE_DSH_RUNTIME=/path/to/deepseek-harness \
bun run test
```

捕获 DSH 会话时选择已 flush 的 generation 文件。目标恢复描述提供 native backend root 和 session identity 对应的文件路径。

```sh
bun run cap save \
  --harness dsh --runtime /path/to/deepseek-harness \
  --session /path/to/session.v4.jsonl.zstd \
  --workspace /path/to/project --resources /path/to/resources \
  --store /path/to/images --ref research-agent

bun run cap load research-agent \
  --store /path/to/images --into /path/to/restored
```
