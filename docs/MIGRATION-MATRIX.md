# Agent Go 迁移能力矩阵

证据快照日期为2026-11-18，审阅实现为`6a224f3`。本页由[结构化矩阵](../benchmark/capabilities/matrix.json)与对应报告生成。每个单元绑定其输入、操作、方向和检查项目。

当前场景已验证单元采用macOS x64的本地合成profile，版本与依赖见各节。

## 场景总览

| 场景 / Harness | Pi | DeepSeek Harness | Codex CLI | Claude Code |
| --- | --- | --- | --- | --- |
| Coding Agent | 限定profile验证 | 限定profile验证 | 适配器未接入 | 适配器未接入 |
| 办公 Agent | 限定profile验证 | 限定profile验证 | 适配器未接入 | 适配器未接入 |
| Personal AI | 未评估 | 未评估 | 适配器未接入 | 适配器未接入 |
| Physical AI | 未评估 | 未评估 | 适配器未接入 | 适配器未接入 |

| 场景 | 当前评估 | 已定义profile | 关键状态依赖 | 证据 |
| --- | --- | --- | --- | --- |
| Coding Agent | 限定profile验证 | 10项原生工具维护、复杂技能闭包与长历史命令 | 源码/变更、编译依赖、工具、项目指令与缓存策略 | [baseline](../benchmark/capabilities/baseline.json) · [integration](../test/integration.test.ts) · [nativeReplay](../benchmark/capabilities/native-coding-replay.json) · [nativeLive](../benchmark/capabilities/native-coding-live.json) · [complexReplay](../benchmark/capabilities/complex-replay.json) · [complexLive](../benchmark/capabilities/complex-live.json) · [gitPack](../benchmark/capabilities/git-pack.json) · [nativeCommands](../benchmark/capabilities/native-commands-long.json) |
| 办公 Agent | 限定profile验证 | Context-Bench合成文本记录查询与写入 | 文档格式、办公软件/API、账号、文件版本与协作状态 | [replay](../benchmark/results/replay-streaming.json) · [live](../benchmark/results/live.json) |
| Personal AI | 未评估 | 日程、邮件、长期偏好、提醒与外部服务 | 用户身份、授权、记忆、定时任务和服务端状态 |  |
| Physical AI | 未评估 | 仿真/设备控制与感知任务 | 设备身份、校准、控制器、现场感知和执行中状态 |  |

办公profile使用合成文本记录。文档格式应用、远程办公插件、个人账号服务及物理设备状态各自保留独立评估单元。

## Harness迁移方向

以下已验证组合固定在macOS x64。Pi版本为1.5.2（90ed3e3），DeepSeek Harness为0.2.2-rc.3（39163dd）。表格行表示源，列表示目标。

| 源 → 目标 | Pi | DeepSeek Harness | Codex CLI | Claude Code |
| --- | --- | --- | --- | --- |
| Pi | 下一请求等价＋工具续用 | 有效历史保留＋工具续用 | 适配器未接入 | 适配器未接入 |
| DeepSeek Harness | 有效历史保留＋工具续用 | 下一请求等价＋工具续用 | 适配器未接入 | 适配器未接入 |
| Codex CLI | 适配器未接入 | 适配器未接入 | 适配器未接入 | 适配器未接入 |
| Claude Code | 适配器未接入 | 适配器未接入 | 适配器未接入 | 适配器未接入 |

同构请求比较映射workspace/resources根路径后完整相等。异构检查源有效user/assistant/tool历史在目标请求中有序保留、工具配对、文件完整性与实际工具执行，目标使用自身system和工具声明。Pi原始分支树的同构保留与跨Harness有效历史转换分别验证。

| 方向 | Replay迁移检查 | 历史Live迁移检查 | 历史Live原题答案 | 证据 |
| --- | --- | --- | --- | --- |
| Pi → Pi | 20/20 | 20/20 | 17/20 | [replay](../benchmark/results/replay-streaming.json) · [live](../benchmark/results/live.json) |
| Pi → DeepSeek Harness | 20/20 | 20/20 | 18/20 | [replay](../benchmark/results/replay-streaming.json) · [live](../benchmark/results/live.json) |
| DeepSeek Harness → Pi | 20/20 | 20/20 | 18/20 | [replay](../benchmark/results/replay-streaming.json) · [live](../benchmark/results/live.json) |
| DeepSeek Harness → DeepSeek Harness | 20/20 | 20/20 | 18/20 | [replay](../benchmark/results/replay-streaming.json) · [live](../benchmark/results/live.json) |

原题答案严格评分另行记录，历史未迁移baseline为34/40。Live原始实验使用QuickJS，后续replay报告记录新增srt探针和实现hash。各报告保留其采集日期与执行环境。

## OS与硬件架构

| 源 → 目标 | macOS | Linux | Windows |
| --- | --- | --- | --- |
| macOS | x64固定版本运行期验收 | x64 · Pi / DSH 原生续写 · HTTP、SSH、Bundle | 未评估 |
| Linux | x64 · Pi / DSH 原生续写 · HTTP、SSH、Bundle | 核心文件系统/CAS/Git/view测试（历史） | 未评估 |
| Windows | 未评估 | 未评估 | 未评估 |

历史 Linux 核心与 CLI 条目采集于2026-11-13，实现952bac2，覆盖21项核心测试及CLI文件/native cwd恢复。原生跨 OS 续写另按传输路径计量。[baseline](../benchmark/capabilities/baseline.json)

| 源 → 目标 | x64 | arm64 |
| --- | --- | --- |
| x64 | 按上述OS/profile分别验收 | 未评估 |
| arm64 | 未评估 | 未评估 |

x64与arm64记录源和目标各自的实际架构。原生二进制、解释器依赖和工具执行单独验收。

## Agent复杂度

| 维度 | 独立计量 | 现有覆盖 | 证据 |
| --- | --- | --- | --- |
| history | 用户轮次、LLM请求数、有效消息数、原始日志字节、分支数、compaction次数 | 实测原生profile含120轮调查、2次压缩、5个真实分支；Pi/DSH各1000轮原生命令恢复与工具续用。历史流式profile另按d1053c9快照记录。 | [replay](../benchmark/results/replay-streaming.json) · [integration](../test/integration.test.ts) · [streaming](../benchmark/capabilities/streaming.json) · [pressure](../benchmark/capabilities/streaming-pressure.json) · [complexReplay](../benchmark/capabilities/complex-replay.json) · [complexLive](../benchmark/capabilities/complex-live.json) · [nativeCommands](../benchmark/capabilities/native-commands-long.json) |
| tools | 工具身份数、调用次数、最长调用链、方言转换、执行副作用 | 10项原生Coding维护，Replay与Live各四方向；read/grep/edit/write/bash实际执行，首批调用按目标请求声明校验。共享project_io基准另保留其历史profile。 | [replay](../benchmark/results/replay-streaming.json) · [live](../benchmark/results/live.json) · [nativeReplay](../benchmark/capabilities/native-coding-replay.json) · [nativeLive](../benchmark/capabilities/native-coding-live.json) · [complexReplay](../benchmark/capabilities/complex-replay.json) · [complexLive](../benchmark/capabilities/complex-live.json) |
| skills | 技能数量、传递依赖深度、配置覆盖顺序、解释器/二进制依赖、目标激活检查 | 5个生效技能、4层传递引用，项目alpha覆盖同名资源shadow；模板与脚本逐项hash、目标激活和实际校验通过。 | [baseline](../benchmark/capabilities/baseline.json) · [integration](../test/integration.test.ts) · [complexReplay](../benchmark/capabilities/complex-replay.json) · [complexLive](../benchmark/capabilities/complex-live.json) |
| files | 已选逻辑字节、文件数、最大文件、Git对象字节、缓存字节、增量传输字节、保存/恢复耗时、峰值内存 | Pi完整迁移1GiB真实高熵文件，100GiB sparse显式omit，64MiB头插16bytes增量<4MiB，两Harness各32MiB缓存重建后实际工具续用。 当前原生Git profile另验证至少256MiB pack的hash、fsck、HEAD及staged/unstaged状态。 | [baseline](../benchmark/capabilities/baseline.json) · [preflight](../benchmark/capabilities/workspace-plan.json) · [streaming](../benchmark/capabilities/streaming.json) · [pressure](../benchmark/capabilities/streaming-pressure.json) · [gitPack](../benchmark/capabilities/git-pack.json) |
| environment | 源/目标Harness与版本、源/目标OS、源/目标架构、宿主运行时、原生依赖重建 | Pi/DSH完整运行期证据集中在macOS x64，Linux x64记录为历史核心/CLI恢复。 | [replay](../benchmark/results/replay-streaming.json) · [baseline](../benchmark/capabilities/baseline.json) |
| external-state | 远程服务/账号数、权限映射、调度器状态、后台进程、设备状态、执行中事务 | 外部账号使用接收端配置，服务事务/后台进程/物理设备连续性逐项评估。 | [baseline](../benchmark/capabilities/baseline.json) |

用户轮次、LLM工具循环请求、消息条数使用各自计数。技能文件随镜像保存，接收端全局技能、扩展及账户通过其自身配置激活。技能依赖闭包与激活后工具行为按profile验收。

## 文件规模与选择

| 操作 | 实测输入 | 观察 |
| --- | --- | --- |
| 历史保存与增量同步 | 4 MiB随机文件＋两轮会话fixture | 重复sync为0对象字节，单字节修改约传输1.05 MB（约1.003 MiB） |
| 历史元数据预检 | 100 GiB sparse已选文件，物理占用0 bytes | 报告107374182400逻辑字节，并标记大文件复核 |
| 历史Git根缓存选择 | Git ignored目录中100 GiB sparse文件 | 排除目录，目录子树字节保持未测量 |

[baseline](../benchmark/capabilities/baseline.json) · [preflight](../benchmark/capabilities/workspace-plan.json)

预检统计已选工作区和资源文件的逻辑字节。Git对象、原生会话、CAS开销与传输字节各自计量。100 GiB条目对应元数据预检。保存、恢复、传输与下一轮工具续用分别记录实际测过的规模。预检后的RSS记录为采样值，峰值内存另行采集。

在Pi或DSH会话中运行`/go plan`，或使用CLI查看完整文件决策。

```sh
bun run agent-go plan --workspace /path/to/project --large-file-bytes 67108864
```

Git根工作区按tracked和非ignored untracked文件选择。子目录与非Git工作区使用内置排除规则。node_modules、__pycache__、凭据文件等按现有规则处理，.git由单独的Git状态捕获处理。默认64 MiB阈值用于复核列表，大文件继续保留其原文件选择结果。当前保存/恢复逐块处理，工作区policy显式记录keep/rebuild/reference/omit。增加--estimate-cas可扫描预计新增CAS对象，显式rebuild --sandbox校验缓存重建。

## 无挂载分发与跨 OS 原生续写

| 方向（x64） | 原生 Harness | 传输 | 实际请求、宿主提示及 write |
| --- | --- | --- | --- |
| macOS → Linux | Pi | bundle / registry / ssh | 3/3 |
| macOS → Linux | DeepSeek Harness | bundle / registry / ssh | 3/3 |
| Linux → macOS | Pi | bundle / registry / ssh | 3/3 |
| Linux → macOS | DeepSeek Harness | bundle / registry / ssh | 3/3 |

两端安装同一发布包。每条路径保存基础检查点，再传输两轮追加内容，在接收端用原生 /go load 继续。脚本化回环 HTTP 提供工具调用，目标 Harness 执行 write 并回传结果。跨 OS 测试使用同构 Harness；外部模型请求为零。检查包括目录及文件权限、相对链接、CRLF、接收端环境和工作区内容。[distributionNative](../benchmark/capabilities/distribution-cross-os.json)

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

新增或重跑评估后，更新对应报告、证据hash、场景/profile、源与目标版本/OS/架构、操作、输入规模和检查项目，再重建本页。检查器核对hash、报告中的方向与断言，拒绝将异构历史保留声明为完整请求等价，拒绝将元数据预检声明为同规模完整迁移。文件选择与新功能通过常规回归和原生安装runner验收。
