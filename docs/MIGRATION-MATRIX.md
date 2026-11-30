# Capsule (`agent-capsule`) 迁移能力矩阵

证据日期为 2026-12-01。当前 `agent-capsule-1.0.0.tgz` 双次洁净树构建 SHA-256 为 `a753337c533e766a439ffaa6d260ee34bfa8c2617442a493cad0f870db4b33d4`。1.0.0 双系统 x64 分发实测发行包 SHA-256 为 `b43b437d746b54717d2f5c3a945ead4fdec93c5f256d27aad3857c73ebcad850`。 较早的规模、原生工具和分发实验按各自采集时的源码版本保存。[结构化矩阵](../benchmark/capabilities/matrix.json)

每个单元列出实际测过的场景、方向和操作。迁移命令独立统计模型调用；Replay 由脚本生成响应，Live 由外部模型续写。工具续写单元同时检查目标宿主实际执行的调用。

## 场景总览

| 场景 / Harness | Pi | DeepSeek Harness | Codex CLI | Claude Code | Antigravity |
| --- | --- | --- | --- | --- | --- |
| Coding Agent | 限定profile验证 | 限定profile验证 | 限定profile验证 | 限定profile验证 | 未评估 |
| 办公 Agent | 限定profile验证 | 限定profile验证 | 未评估 | 未评估 | 未评估 |
| Personal AI | 限定profile验证 | 限定profile验证 | 未评估 | 未评估 | 未评估 |
| Physical AI | 未评估 | 未评估 | 未评估 | 未评估 | 未评估 |

| 场景 | 当前评估 | 已定义profile | 关键状态依赖 | 证据 |
| --- | --- | --- | --- | --- |
| Coding Agent | 限定profile验证 | 原生工具维护、Git 暂存区与四宿主接力 | 源码/变更、编译依赖、工具、项目指令与缓存策略 | [baseline](../benchmark/capabilities/baseline.json) · [integration](../test/integration.test.ts) · [threeHarnessCoding](../benchmark/capabilities/three-harness-coding.json) · [relayReplay](../benchmark/capabilities/relay-replay.json) · [relayLive](../benchmark/capabilities/relay-live.json) · [fourHostCoding](../benchmark/capabilities/four-harness-coding.json) · [candidateReplay](../benchmark/capabilities/candidate-replay.json) · [nativeReplay](../benchmark/capabilities/native-coding-replay.json) · [nativeLive](../benchmark/capabilities/native-coding-live.json) · [complexReplay](../benchmark/capabilities/complex-replay.json) · [complexLive](../benchmark/capabilities/complex-live.json) · [gitPack](../benchmark/capabilities/git-pack.json) · [nativeCommands](../benchmark/capabilities/native-commands-long.json) |
| 办公 Agent | 限定profile验证 | Real DOCX/XLSX with tracked review and recalculated formulas (Pi → DSH) | OOXML 包、接收者稿件、文档技能和独立公式计算引擎 | [replay](../benchmark/results/replay-streaming.json) · [live](../benchmark/results/live.json) · [domainWorkflows](../benchmark/capabilities/domain-workflows.json) |
| Personal AI | 限定profile验证 | Scoped calendar, preferences and idempotent reminders over loopback HTTP (DSH → Pi) | 接收者授权、时区、作用域和持久幂等键 | [domainWorkflows](../benchmark/capabilities/domain-workflows.json) |
| Physical AI | 未评估 | 仿真/设备控制与感知任务 | 设备身份、校准、控制器、现场感知和执行中状态 |  |

办公的真实文档路径为 Pi → DSH，包括完整迁移和工作流挂载，分别检查 DOCX 段落样式与批注、XLSX 跨表公式及重新计算。Personal AI 路径为 DSH → Pi，回环服务检查接收者授权、时区和持久幂等键。两组由脚本化 HTTP 驱动宿主；历史 Context-Bench 文本另有 Replay 与 Live 成绩。

## Harness迁移方向

以下已验证组合覆盖 macOS x64 与 Apple Silicon (macOS arm64)。Pi版本为1.5.2（90ed3e3），DeepSeek Harness为0.2.2-rc.3（39163dd）。Codex CLI 固定在官方 0.135.0 发行包。Claude Code 使用官方 2.1.332 程序。表格行表示源，列表示目标。Antigravity 读取桌面端生成的完整 JSONL。聊天技能安装和日志转换分别验收；原生接收必须经该宿主重新打开并续聊。[Antigravity 数据与验证范围](reports/antigravity-migration.md)

Antigravity 源方向使用 Google SDK 的两轮完整轨迹及测试工作区索引。四个接收端均从原生列表读取、发起两次本地回环模型请求并写入测试文件，迁移操作本身模型请求数为 0。DSH 目录冷导入 182.268 ms；已列出会话后按序号导入 99.044 ms，另计列表 78.825 ms。SDK 自捕获实测剔除了发起交接的当前轮，Pi 保留上一轮业务对话。全表保留实际验证层级。[四端原生收据与历次尝试](../benchmark/capabilities/antigravity-outbound.json) · [自捕获证据](../benchmark/capabilities/antigravity-active-caller.json)

接收端的工作区挂载单独验收。Pi 胶囊挂载到已有项目后，macOS x64 上的官方 agy 1.5.20 在新聊天的第一条回环请求中带入了项目规则、技能说明和来源对话摘录。这项操作只写项目定制文件。原生会话列表与历史导入的评级维持原有门禁。[实测回执](../benchmark/capabilities/antigravity-workspace-attach.json) · [用法](ADDING-A-HARNESS.md#antigravity-workspace-handoff)

另在 macOS x64 和 Linux x64 上分别用官方 agy 1.5.20 建立项目和摘要索引。两端的原生前台命令都把上一个已闭合的业务轮交给 Pi。CLI 根会话的轨迹 ID 与会话 ID 不同，实测身份对和每次接力回执均单独保存。[CLI 实验记录](../benchmark/capabilities/antigravity-cli-caller.json)

| 源 → 目标 | Pi | DeepSeek Harness | Codex CLI | Claude Code | Antigravity |
| --- | --- | --- | --- | --- | --- |
| Pi | 10/10 Replay · 1/1 付费续写 | 10/10 Replay · 1/1 付费续写 | 10/10 Replay · 1/1 付费续写 | 10/10 Replay · 付费续写未测 | 原生接收未验证 |
| DeepSeek Harness | 10/10 Replay · 1/1 付费续写 | 10/10 Replay · 1/1 付费续写 | 10/10 Replay · 1/1 付费续写 | 10/10 Replay · 付费续写未测 | 原生接收未验证 |
| Codex CLI | 10/10 Replay · 1/1 付费续写 | 10/10 Replay · 1/1 付费续写 | 10/10 Replay · 1/1 付费续写 | 10/10 Replay · 付费续写未测 | 原生接收未验证 |
| Claude Code | 10/10 Replay · 1/1 付费续写 | 10/10 Replay · 1/1 付费续写 | 10/10 Replay · 1/1 付费续写 | 10/10 Replay · 付费续写未测 | 原生接收未验证 |
| Antigravity | SDK 日志 · 原生列出、续聊、工具写入 | SDK 日志 · 原生列出、续聊、工具写入 | SDK 日志 · 原生列出、续聊、工具写入 | SDK 日志 · 原生列出、续聊、工具写入 | 原生接收未验证 |

Pi 和 DSH 同构请求按工作区和资源根路径映射比较。macOS 与 Linux 的 Codex 同构实验同时记录独立接收者模型视图和完整 HTTP 请求，后者包含设备安装标识；两端预置同一合成安装标识时也验证请求体完全相等。Pi/DSH 的 Context-Bench 异构检查验证有效 user/assistant/tool 历史有序保留、工具配对、文件完整性和工具执行。九方向编码任务检验目标宿主的原生工具与任务结果。Pi原始分支树的同构保留与跨Harness有效历史转换分别验证。

| 历史 Context-Bench 方向 | Replay迁移检查 | Live迁移检查 | Live原题答案 | 证据 |
| --- | --- | --- | --- | --- |
| Pi → Pi | 20/20 | 20/20 | 17/20 | [replay](../benchmark/results/replay-streaming.json) · [live](../benchmark/results/live.json) |
| Pi → DeepSeek Harness | 20/20 | 20/20 | 18/20 | [replay](../benchmark/results/replay-streaming.json) · [live](../benchmark/results/live.json) |
| DeepSeek Harness → Pi | 20/20 | 20/20 | 18/20 | [replay](../benchmark/results/replay-streaming.json) · [live](../benchmark/results/live.json) |
| DeepSeek Harness → DeepSeek Harness | 20/20 | 20/20 | 18/20 | [replay](../benchmark/results/replay-streaming.json) · [live](../benchmark/results/live.json) |

### 四宿主编码与工作流分享

十题 × 十六方向在 macOS x64 完成 160/160 次原生工具 Replay，接收端首批工具 160/160 合法；Apple Silicon (macOS arm64) 实机在源码快照 `4e9cdcf` 另行完成十六方向全覆盖原生工具 Replay（16/16）及 12/12 `.capsule` 静态文件挂载。付费测试为一道 slug 题 × 四源三目标，12/12 完成，28/28 个首批调用合法。Claude 源为官方程序加回环 Messages 服务；付费目标为 Pi、DSH、Codex。两组的迁移请求均为 0。四棒顺序为 Claude → Codex → Pi → DSH。三份公开模板在只读 HTTP 上分别挂入四种宿主的已有项目，共 12/12。 [candidateReplay](../benchmark/capabilities/candidate-replay.json) · [fourHostCoding](../benchmark/capabilities/four-harness-coding.json) · [sprintPackage](../benchmark/capabilities/sprint-package.json) · [darwinArm64](../benchmark/capabilities/darwin-arm64.json)

### 1 GiB 冷暖成本

本机 Registry 试验按冷发布、无修改重复、小改动追加两轮的顺序取数。总时长包含 save 与 push。 [warmTrials](../benchmark/capabilities/warm-trials.json) · [darwinArm64](../benchmark/capabilities/darwin-arm64.json)

| 平台 | 冷发布（秒） | 无改动（毫秒） | 小改动（毫秒） | 小改大文件重读（B） |
| --- | --- | --- | --- | --- |
| darwin-x64 | 90.29 | 293.04 | 763.26 | 0 |
| linux-x64 | 87.91 | 211.97 | 498.79 | 0 |
| darwin-arm64 | 30.71 | 12.95 | 159.91 | 0 |

### 历史三方原生编码与接力

三类 Harness 各自执行内置工具。十项维护任务各经九个 Replay 方向恢复，检查单元测试、Git 暂存区、工作区和首批工具参数。Live 使用同一项 slug 维护任务走九个方向。Replay 通过 90/90 条，Live 通过 9/9 条，Live 首批工具名称和参数合法 24/24 次，整个 Live 实验发出 95 次外部推理请求。 两个方向的三棒实验在第二棒后重新保存，由第三款 Harness 修复或验证同一工程。[threeHarnessCoding](../benchmark/capabilities/three-harness-coding.json) · [codexEquivalence](../benchmark/capabilities/codex-equivalence.json) · [relayReplay](../benchmark/capabilities/relay-replay.json) · [relayLive](../benchmark/capabilities/relay-live.json)

导师在 Pi 会话中教授三条行文规则。提炼后的镜像先通过公开 AGB 导入中转仓，再经 Registry 分发，最终挂载到已有学生项目进行一次 DSH 续写。导师 Live 实测包（可执行文件已与当前包逐字节比对）的 4 次迁移中，4 次在 DSH 首请求完整保留三轮教学。三条规则在首次实际写入中同时遵守 3/4，在最终文件中同时遵守 3/4。原地 DSH 首次写入 1/2，最终文件 1/2。较早发行包单独复核，迁移保真 4/4、首次写入 0/4、最终文件 1/4。[mentorLive](../benchmark/capabilities/mentor-live.json) · [mentor65325b92](../benchmark/capabilities/mentor-65325b92.json) · [domainWorkflows](../benchmark/capabilities/domain-workflows.json)

原题答案严格评分另行记录，历史未迁移baseline为34/40。Live原始实验使用QuickJS，后续replay报告记录新增srt探针和实现hash。各报告保留其采集日期与执行环境。

## OS与硬件架构

| 源 → 目标 | macOS | Linux | Windows |
| --- | --- | --- | --- |
| macOS | x64 与 Apple Silicon (darwin-arm64) 实机运行期验收 | x64 三宿主异构续写；历史 Pi/DSH 同构续写 | 未评估 |
| Linux | x64 三宿主异构续写；历史 Pi/DSH 同构续写 | x64 Codex 同构请求对照；历史核心与 CLI 验收 | 未评估 |
| Windows | 未评估 | 未评估 | 未评估 |

macOS x64 与 Linux x64 双向覆盖 Pi、DSH、Codex。每个源宿主和传输方式在每个方向交付一次镜像，同一份接收图分别供另外两个宿主恢复。共 18 次跨机传输、36 次异构原生续写。每种传输的首次对象载荷为 1,060,885–1,097,999 字节，追加两轮的对象载荷为 8,719–30,534 字节。重复 Registry/SSH 传输的对象载荷为 0。增量 AGB 的完整归档大小为 9,519–31,335 字节。 迁移命令产生 0 次推理调用。回环 HTTP 驱动每次续写的两个请求，目标操作系统执行原生 write 或 apply_patch 并回传结果。[heterogeneousOS](../benchmark/capabilities/heterogeneous-os.json)

历史 Linux 核心与 CLI 条目采集于2026-11-13，实现952bac2，覆盖21项核心测试及CLI文件/native cwd恢复。原生跨 OS 续写另按传输路径计量。[baseline](../benchmark/capabilities/baseline.json)

| 源 → 目标 | x64 | arm64 |
| --- | --- | --- |
| x64 | 按上述OS/profile分别验收 | x64 归档在 darwin-arm64 实机导入、Merkle 根一致与四宿主恢复 |
| arm64 | darwin-arm64 实机生成 CAPSULE1 归档并通过 CAS 全图 fsck 闭环校验 | Apple Silicon 实机 Node 22/24/Bun 安装、16 路四宿主原生工具与 1 GiB 热缓存验收 |

x64与arm64记录源和目标各自的实际架构。原生二进制、解释器依赖和工具执行单独验收。

### 2026-11-26 版本兼容及 ARM 实机与制品验收

三款固定格式共有 12 份变异记录。6 份兼容扩展在同构恢复时保留原生数据并给出告警，另 6 份触发拒绝后，旧 ref 仍可恢复。官方 Codex 0.135.0 实际读取了带模拟 0.136.2 声明的日志，迁移时 0 次请求，恢复后原生 shell 完成文件写入。

| 平台 | 观察层次 | 实测内容 |
|---|---|---|
| macOS arm64 | 物理实机运行 | Apple Silicon 实机双次可复现构建 `agent-capsule-1.0.0.tgz`（`a753337c533e…`），隔离安装于 Node 22/24 与 Bun（删除解包源码树），通过四宿主 16/16 原生工具回环 Replay、Pi/DSH `/cap` 插件、12/12 `.capsule` 挂载、`x64 ↔ arm64` 对象图互通与 1 GiB 热缓存门禁。 |
| Linux arm64 | 模拟执行 CLI | x64 主机的 QEMU 10.0.13 与 srt 内运行 AArch64 Node 22.3、Node 24.22.3 和 Bun 1.4.4，三套均保存 Codex、恢复三种目标并校验工作文件，通过 fsck 后从 SQLite 副本修复缺失对象。 |
| macOS / Linux x64 | 物理运行 | 前文的真实宿主与跨机续写归属于各自冻结版本。 |

[逐例回执、平台与制品摘要](../benchmark/capabilities/schema-platform.json) · [Apple Silicon 实机回执](../benchmark/capabilities/darwin-arm64.json) · [宿主兼容与实测条件](reports/schema-compatibility.md)

## Agent复杂度

| 维度 | 独立计量 | 现有覆盖 | 证据 |
| --- | --- | --- | --- |
| history | 用户轮次、LLM请求数、有效消息数、原始日志字节、分支数、compaction次数 | 历史 Pi/DSH 原生实验含120轮调查、2次压缩、5个真实分支；Pi/DSH各1000轮原生命令恢复与工具续用。历史流式profile另按d1053c9快照记录。 | [replay](../benchmark/results/replay-streaming.json) · [integration](../test/integration.test.ts) · [streaming](../benchmark/capabilities/streaming.json) · [pressure](../benchmark/capabilities/streaming-pressure.json) · [complexReplay](../benchmark/capabilities/complex-replay.json) · [complexLive](../benchmark/capabilities/complex-live.json) · [nativeCommands](../benchmark/capabilities/native-commands-long.json) |
| tools | 工具身份数、调用次数、最长调用链、方言转换、执行副作用 | Pi、DSH、Codex 原生工具九方向编码维护；工具名、参数、测试和暂存状态逐条核验；双向三棒接力在第二棒后再保存。 | [replay](../benchmark/results/replay-streaming.json) · [live](../benchmark/results/live.json) · [threeHarnessCoding](../benchmark/capabilities/three-harness-coding.json) · [relayReplay](../benchmark/capabilities/relay-replay.json) · [relayLive](../benchmark/capabilities/relay-live.json) · [nativeReplay](../benchmark/capabilities/native-coding-replay.json) · [nativeLive](../benchmark/capabilities/native-coding-live.json) · [complexReplay](../benchmark/capabilities/complex-replay.json) · [complexLive](../benchmark/capabilities/complex-live.json) |
| skills | 技能数量、传递依赖深度、配置覆盖顺序、解释器/二进制依赖、目标激活检查 | 历史 Pi/DSH 组合含5个生效技能、4层传递引用，项目 alpha 覆盖同名资源。1.0.0 双系统 Pi/DSH 原生插件共四次挂载，在接收端下一轮实际请求中发现技能说明。 | [baseline](../benchmark/capabilities/baseline.json) · [integration](../test/integration.test.ts) · [mentorLive](../benchmark/capabilities/mentor-live.json) · [heterogeneousOS](../benchmark/capabilities/heterogeneous-os.json) · [domainWorkflows](../benchmark/capabilities/domain-workflows.json) · [complexReplay](../benchmark/capabilities/complex-replay.json) · [complexLive](../benchmark/capabilities/complex-live.json) |
| files | 已选逻辑字节、文件数、最大文件、Git对象字节、缓存字节、增量传输字节、保存/恢复耗时、峰值内存 | 历史流式实验中，Pi完整迁移1GiB真实高熵文件，100GiB sparse显式omit，64MiB头插16bytes增量<4MiB，两Harness各32MiB缓存重建后实际工具续用。 历史原生Git profile另验证至少256MiB pack的hash、fsck、HEAD及staged/unstaged状态。 | [baseline](../benchmark/capabilities/baseline.json) · [preflight](../benchmark/capabilities/workspace-plan.json) · [streaming](../benchmark/capabilities/streaming.json) · [pressure](../benchmark/capabilities/streaming-pressure.json) · [gitPack](../benchmark/capabilities/git-pack.json) |
| environment | 源/目标Harness与版本、源/目标OS、源/目标架构、宿主运行时、原生依赖重建 | macOS x64、Apple Silicon (macOS arm64) 与 Linux x64 实机验证。三种传输、双向异构目标运行期、原生工具与 x64↔arm64 对象图互通。 | [replay](../benchmark/results/replay-streaming.json) · [baseline](../benchmark/capabilities/baseline.json) · [heterogeneousOS](../benchmark/capabilities/heterogeneous-os.json) · [codexEquivalence](../benchmark/capabilities/codex-equivalence.json) · [darwinArm64](../benchmark/capabilities/darwin-arm64.json) |
| external-state | 远程服务/账号数、权限映射、调度器状态、后台进程、设备状态、执行中事务 | 本地日历与提醒服务验证接收者凭据重绑、时区、预检与幂等接续。外部 SaaS 账号和物理设备独立评估。 | [baseline](../benchmark/capabilities/baseline.json) · [domainWorkflows](../benchmark/capabilities/domain-workflows.json) |

用户轮次、LLM工具循环请求、消息条数使用各自计数。技能文件随镜像保存，接收端全局技能、扩展及账户通过其自身配置激活。技能依赖闭包与激活后工具行为按profile验收。

## 文件规模与选择

| 操作 | 实测输入 | 观察 |
| --- | --- | --- |
| 历史保存与增量同步 | 4 MiB随机文件＋两轮会话fixture | 重复sync为0对象字节，单字节修改约传输1.05 MB（约1.003 MiB） |
| 历史元数据预检 | 100 GiB sparse已选文件，物理占用0 bytes | 报告107374182400逻辑字节，并标记大文件复核 |
| 历史Git根缓存选择 | Git ignored目录中100 GiB sparse文件 | 排除目录，目录子树字节保持未测量 |

[baseline](../benchmark/capabilities/baseline.json) · [preflight](../benchmark/capabilities/workspace-plan.json)

预检统计已选工作区和资源文件的逻辑字节。Git对象、原生会话、CAS开销与传输字节各自计量。100 GiB条目对应元数据预检。保存、恢复、传输与下一轮工具续用分别记录实际测过的规模。预检后的RSS记录为采样值，峰值内存另行采集。

在Pi或DSH会话中运行`/cap plan`，或使用CLI查看完整文件决策。

```sh
bun run cap plan --workspace /path/to/project --large-file-bytes 67108864
```

Git根工作区按tracked和非ignored untracked文件选择。子目录与非Git工作区使用内置排除规则。node_modules、__pycache__、凭据文件等按现有规则处理，.git由单独的Git状态捕获处理。默认64 MiB阈值用于复核列表，大文件继续保留其原文件选择结果。当前保存/恢复逐块处理，工作区policy显式记录keep/rebuild/reference/omit。增加--estimate-cas可扫描预计新增CAS对象，显式rebuild --sandbox校验缓存重建。

## 无挂载分发与跨 OS 原生续写

| 方向（x64） | 原生 Harness | 传输 | 实际请求、宿主提示及 write |
| --- | --- | --- | --- |
| macOS → Linux | Pi | bundle / registry / ssh | 3/3 |
| macOS → Linux | DeepSeek Harness | bundle / registry / ssh | 3/3 |
| Linux → macOS | Pi | bundle / registry / ssh | 3/3 |
| Linux → macOS | DeepSeek Harness | bundle / registry / ssh | 3/3 |

两端安装同一发布包。每条路径保存基础检查点，再传输两轮追加内容，在接收端用宿主的原生加载命令继续。脚本化回环 HTTP 提供工具调用，目标 Harness 执行 write 并回传结果。这组历史测试覆盖同构 Harness，外部模型请求为零。检查包括目录及文件权限、相对链接、CRLF、接收端环境和工作区内容。[distributionNative](../benchmark/capabilities/distribution-cross-os.json)

HTTP 独立带宽门禁使用 64 MiB 工作文件和 128 轮源历史。首发对象 67,188,974 字节，追加两轮传输 6 个对象、19,540 字节，含控制数据的请求体合计 20,184 字节。重复 push/pull 的对象字节及重复 pull 的 inventory 字节均为 0。中断、重启与 CAS 竞争证据见报告。[distributionRegistry](../benchmark/capabilities/distribution-registry.json)

## 流式规模与重建验收

本组采集源码快照为`d1053c9`，各源码和发行文件hash按该快照核验。

| profile | 输入与操作 | 观察 |
| --- | --- | --- |
| Pi完整迁移 | 1GiB真实高熵工作文件＋2000轮原生会话，save→sync→load | 采样进程树峰值235880448 bytes，768MiB watchdog通过 |
| Sparse策略 | 100GiB sparse，显式omit | 物理0bytes，manifest记录逻辑大小，恢复后省略 |
| CDC头插 | 64MiB归档头部插入16bytes | 新增1546702 bytes，门禁<4MiB |
| Pi与DSH长历史 | 各10000轮原生投影，各20000条消息 | 磁盘spool descriptor<4096bytes |
| Pi与DSH缓存 | 各32MiB缓存省略→srt重建→下一轮工具 | 正例工具成功，错误omit负例各一次工具失败 |

上述规模profile固定macOS x64与所列Harness版本。1GiB完整迁移profile使用Pi，DSH长期历史对应捕获投影，缓存闭环覆盖两者。RSS为外部进程树采样值，采样间瞬态另有测量边界。新捕获单记录/header上限64MiB，旧v1读取按最大记录分配，ID与坐标元数据随记录数量增长。[streaming](../benchmark/capabilities/streaming.json) · [pressure](../benchmark/capabilities/streaming-pressure.json)

## 原生工具与复杂编码验收

本组绑定采集时源码快照`340e94c`及其hash、macOS x64与上述Pi/DSH固定版本。每种模式运行10项原生Coding维护、四个恢复方向。模型续写调用接收端实际声明的工具；迁移操作本身调用模型0次，注册自定义桥接工具0个。

| 方向 | Replay路径 | Live路径 | Replay首批调用schema合法 | Live首批调用schema合法 |
| --- | --- | --- | --- | --- |
| DeepSeek Harness → DeepSeek Harness | 10/10 | 10/10 | 10/10 | 20/20 |
| DeepSeek Harness → Pi | 10/10 | 10/10 | 10/10 | 20/20 |
| Pi → DeepSeek Harness | 10/10 | 10/10 | 10/10 | 20/20 |
| Pi → Pi | 10/10 | 10/10 | 10/10 | 20/20 |

首批调用按各HTTP请求实际返回的调用数计量，允许模型并行返回多个调用。表中比值表示工具名称和参数符合接收端schema；完整任务结果、关键编辑错误与Git状态分别验收。[nativeReplay](../benchmark/capabilities/native-coding-replay.json) · [nativeLive](../benchmark/capabilities/native-coding-live.json)

| 组合profile | 输入与操作 | 观察 |
| --- | --- | --- |
| 复杂编码 | 120轮源调查、2次压缩、5分支；选择非末尾branch 2 | Replay 20/20分支，Live组合20/20分支；每个分支实际native read续用，四个选中分支由真实模型继续 |
| 技能闭包 | 5个技能、4层引用，含模板、脚本与同名shadow | 逐资源hash、项目配置优先级、当前Todo首HTTP可见、目标catalog与native edit/bash校验通过 |
| Git pack | 268517679 bytes，save→sync→load | pack hash、git fsck、HEAD、staged/unstaged状态一致；CAS最大chunk不超过4MiB |
| 原生命令 | Pi与DSH各1000轮，四方向native save/load及恢复后再save | 命令模型请求0次；恢复后目标请求header与native工具续用通过 |

复杂组合探索读取缺失为0，关键工具错误为0。

复杂源历史通过scripted native loops构造；Live模型仅接手续写四个选中分支，其余分支通过native reader replay验收。选中分支遍历五个技能及模板/脚本，read后edit，实际运行verifier、bun test和两种Git diff。所有模型程序均在srt内执行，provider credential仅由沙箱外coordinator持有，阶段进程树RSS受768MiB watchdog检查。[complexReplay](../benchmark/capabilities/complex-replay.json) · [complexLive](../benchmark/capabilities/complex-live.json) · [gitPack](../benchmark/capabilities/git-pack.json) · [nativeCommands](../benchmark/capabilities/native-commands-long.json) · [nativeAttempts](../benchmark/capabilities/native-attempts.json)

## 更新与复核

```sh
bun benchmark/capabilities/check.ts
bun benchmark/capabilities/check.ts --write
```

新增或重跑评估后，更新对应报告、证据hash、场景/profile、源与目标版本/OS/架构、操作、输入规模和检查项目，再重建本页。检查器核对hash、报告中的方向与断言，拒绝将异构历史保留声明为完整请求等价，拒绝将元数据预检声明为同规模完整迁移，拒绝将x64回执冒充arm64。文件选择与新功能通过常规回归和原生安装runner验收。
