[English](README.md) | [简体中文](README.zh-CN.md)

<div align="center">
  <img src="docs/assets/logo-mark.svg" width="64" height="64" alt="">
  <h1>Agent Go</h1>
  <p><strong>给有状态的 AI Agent 用的 <code>docker commit</code> 与 <code>git push</code>。</strong></p>
  <p>在 Claude Code、Codex CLI、DeepSeek Harness 和 Pi 之间带走会话、工具历史与 Git 工作区。</p>
  <p><code>0 迁移 Token</code> · <code>四宿主 · 16 个方向</code> · <code>SHA-256 / Gear CDC</code> · <code>macOS / Linux</code> · <a href="LICENSE">MIT</a></p>
  <p><a href="docs/product/index.html">产品主页</a> · <a href="docs/MIGRATION-MATRIX.md">能力矩阵</a> · <a href="docs/REGISTRY-PROTOCOL-V1.md">分发协议</a> · <a href="docs/BUILTIN-TOOL-DIALECTS.md">工具方言</a></p>
</div>

<p align="center"><picture>
  <source media="(max-width:552px)" srcset="docs/assets/demos/demo-quota-failover-compact.svg">
  <img src="docs/assets/demos/demo-quota-failover.svg" width="880" alt="Claude 遇到 429 后迁往 Codex 和 DSH 的终端实录">
</picture></p>

## 三行接手当前项目

在有已结束会话的项目目录运行。第一行指向下载的发行包。CLI 自动寻找当前工程最近的可保存会话；最后一行输出目标 Codex 的接续命令。

```sh
npm install -g ./agent-go-1.0.0.tgz
agent-go save
agent-go migrate --to codex
```

也可以用 `npx --yes --package=./agent-go-1.0.0.tgz agent-go doctor` 直接运行包内 CLI。Bun 对应的临时运行命令是 `bun x --package ./agent-go-1.0.0.tgz agent-go doctor`。

## 十秒试用一个预热 Agent

从包含纠偏记录的公开模板开始。三个模板各有四轮示范、一个项目技能和一份工作表。打开产品页的 **Starter agents**，选择宿主并复制当前站点的一行命令。也可在仓库根运行下面第一条，在另一终端从已有论文目录的上一级运行第二条。

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs/product
agent-go clone http://127.0.0.1:8000/hub/systems-paper-reviewer --attach ./my-paper --target claude
```

可选模板为 `tdd-bug-hunter`、`systems-paper-reviewer`、`safe-refactor-architect`。下载端校验归档大小、SHA-256 和镜像根；默认遇到文件冲突会停下。[静态 Hub 协议与发布](docs/STATIC-HUB.md)

## 为什么需要 Agent Go？

修一个 bug 聊到第五十轮，真正值钱的东西已经散在好几个地方。哪条路试过没走通，哪个术语刚纠正，工具读到了哪一行，哪些改动已经进了 Git 暂存区。此时合盖、换机器或切换 Harness，光靠一份聊天记录，还得把工程现场手动拼回去。Agent Go 在一轮结束时就地存档，让下一次工具调用能在新环境接着干。保存和传输全程零模型调用。

## 一张表看懂

`SKILL.md` 像 `Dockerfile`，写下的是怎样从头搭建工作流。Agent Image 像 `docker commit`，把实际跑过、纠正过的会话存下来。给镜像一个名字，就能像 Git ref 那样推送和拉取。

| | Skill / 提示词 | 原始聊天导出 | Agent Image |
|---|---|---|---|
| 制作成本 | 编写并维护指令 | 导出或复制记录 | 保存已完成的一轮 |
| 现场反馈 | 手动把纠偏写回指令 | 纠偏留在文本里 | 按顺序保留对话、工具结果和选定技能 |
| 跨 Harness 执行 | 自行备齐工具和文件 | 重建目标会话 | 由适配器改写支持的原生工具轨迹 |
| 迁移 Token | 复制文件为零 | 复制为零，让模型重读或总结会消耗 Token | 迁移全程零模型调用 |
| 增量带宽 | 取决于技能分发方式 | 取决于导出格式 | 只传接收端缺失的内容寻址对象 |
| 剥离私稿 | 打包时选择文件 | 逐段检查导出的内容 | 选轮次、选路径，再审计整个可达对象图 |

## 三种用法

### 1. 换工具不断片

Codex CLI 找到 slug 格式化器的 bug，打补丁并把第一处修复暂存。Pi 从这里接手，修第二个文件，补上回归测试。DeepSeek Harness 打开 **Pi 刚保存的新检查点**，跑测试，分别检查暂存区和工作区的 Git diff。页首展示另一条实录：Claude 遇到 429 后分别迁往 Codex 或 DSH，保留待办和未回答的请求。每一棒调用当前宿主自己的内置工具。[终端文字稿](docs/assets/demos/README.md#cross-harness-relay) · [双向三棒接力报告](docs/reports/tri-harness-relay.md)

### 2. 合盖即走，只传增量

跑完下方快速上手，把 `REGISTRY` 设为正在运行的 Agent Go HTTP Registry 地址。首次推送建立基线，之后按 SHA-256 协商缺失对象。在接收端准备自己的可写 `DEMO` 目录，执行拉取和恢复。

```sh
agent-go push checkpoint --store "$DEMO/store" --to "$REGISTRY" --ref checkpoint
agent-go pull checkpoint --from "$REGISTRY" --store "$DEMO/received" --ref checkpoint
agent-go load checkpoint --store "$DEMO/received" --into "$DEMO/desk" --target pi
```

<p align="center"><picture>
  <source media="(max-width:552px)" srcset="docs/assets/demos/demo-warm-push-compact.svg">
  <img src="docs/assets/demos/demo-warm-push.svg" width="880" alt="增量传输工作区，在接收端恢复会话">
</picture></p>

两台机器可以通过 SSH 直连，向 `sync` 或 `migrate` 提供 `ssh://user@host/absolute/store` 即可。离线时可打成单个 `.agb` 文件；接收端已有基线镜像时，也能只发相对基线的增量包。[终端文字稿](docs/assets/demos/README.md#cross-device-sync) · [Registry、SSH 和离线包协议](docs/REGISTRY-PROTOCOL-V1.md)

### 3. 把审稿方法交给学生，私稿留在导师手上

选中导师纠正审稿顺序的那一轮。`skeleton` 随镜像带走项目指令和显式选中的脚手架，后面修改私稿的轮次及草稿正文可以从分享内容中剔除。

```sh
agent-go distill checkpoint --store "$DEMO/store" --ref teaching --turns 1 --workspace-mode skeleton
agent-go audit-share teaching --store "$DEMO/store"
agent-go bundle create teaching --store "$DEMO/store" --public -o "$DEMO/teaching.agb"
```

<p align="center"><picture>
  <source media="(max-width:552px)" srcset="docs/assets/demos/demo-mentor-distill-compact.svg">
  <img src="docs/assets/demos/demo-mentor-distill.svg" width="880" alt="选取教学轮次，审计镜像，并挂载到学生已有的论文目录">
</picture></p>

学生导入包后，可以直接挂载到自己正在写的论文目录。每次挂载都创建新会话身份；默认遇到已有同名文件就停止。公开分享前还可以加入私稿词表，检查具体句子是否残留。[终端文字稿](docs/assets/demos/README.md#mentor-distillation) · [提炼、审计和安全挂载](docs/WORKFLOW-SHARING.md)

## 30 秒快速上手

**独立 CLI。** 下载发行包，使用 Node.js 22+ 或 Bun 1.4+。任选一种方式安装。

```sh
npm install -g ./agent-go-1.0.0.tgz
# 或者
bun add -g ./agent-go-1.0.0.tgz
```

在已有 Pi、DSH 或 Codex 完整会话的项目目录里运行：

```sh
agent-go doctor
agent-go sessions
agent-go save checkpoint
agent-go load checkpoint --to codex
```

最后一条命令会打印可直接执行的接续命令，并为 Codex 指定独立的状态目录。保存时默认选择当前项目最近完成的一轮。可以用 `--harness pi` 限定来源，用 `--pick` 在终端里选，或用 `--strict-single` 让脚本仅在匹配到一条会话时继续。默认 Store 和新的恢复目录均在 `${AGENT_GO_HOME:-~/.agent-go}` 下。发行包已含宿主读取器，维护者可通过 `--runtime` 指定源码树做对照。

| 平台 | 安装路径与验证范围 |
|---|---|
| macOS x64 | 已实测 Bun CLI 和 Pi / DSH 原生安装，以及跨机恢复后的工具续写。 |
| macOS arm64 | CLI 选用 arm64 Bun，Pi / DSH 选用 arm64 Node.js。发行包已做架构检查，Mac 上的原生工具续写实测使用 Intel 机器。 |
| Linux x64 | 源码和发行包使用相同的安装命令。Linux x64 实机已通过跨机工具续写。 |

**宿主内置 `/go`。** 在仓库或解压后的包目录选择对应宿主的命令，然后重新打开宿主。原生插件验收使用 Node.js 24、Pi 1.5.2 和 DSH 0.2.2-rc.3。[安装步骤与架构核查](docs/reports/install-platforms.md)

```sh
pi install "$PWD"
dsh plugin --profile tui add "$PWD"
```

```text
/go plan
/go save checkpoint
/go migrate --target codex
/go status
```

**无需模型账号就能试。** 安装 CLI 后，在仓库根目录或发行包解压后的根目录执行整段命令。示例会创建一轮已结束的 Codex 0.135.0 会话、含私密笔记的源项目，以及一份已写好的学生论文。两个独立 Store 模拟两台机器。

<!-- quickstart:begin -->
```sh
DEMO="$(mktemp -d "${TMPDIR:-/tmp}/agent-go.XXXXXX")"
bun examples/quickstart/setup.ts "$DEMO"
agent-go save --harness codex --session "$DEMO/rollout.jsonl" --workspace "$DEMO/project" --store "$DEMO/store" --ref checkpoint
agent-go load checkpoint --store "$DEMO/store" --into "$DEMO/restored" --target codex
agent-go fork checkpoint --store "$DEMO/store" --ref experiment
agent-go migrate experiment --store "$DEMO/store" --to "$DEMO/peer" --into "$DEMO/pi" --target pi
agent-go distill checkpoint --store "$DEMO/store" --ref review --turns 1 --workspace-mode skeleton
agent-go load review --store "$DEMO/store" --attach "$DEMO/paper" --target dsh --on-conflict fail
```
<!-- quickstart:end -->

学生原文在 `$DEMO/paper/draft.md`，挂载后项目中会多出 `AGENTS.md`。每次恢复都会返回包含会话路径和工作区的回执。换成自己的会话时，选择固定版本 Codex CLI 的已完成 rollout，或在 Pi、DSH 内执行 `/go save`。[Codex 原生续写与隔离配置](docs/reports/codex-migration.md)

## 底层怎样工作

![Agent Image v1 对象图与确定性恢复流程](docs/assets/diagrams/architecture-overview.svg)

1. **同一会话，两种表示。** 原生日志保留宿主自己的分支、压缩和事件；规范化提示视图保留能投影到另一款宿主的有效历史。Prompt-View Equivalence 通过路径映射后的下一次真实模型请求比对。可执行工具、权限和凭据由接收端提供。[Pi](docs/reports/pi-migration.md) · [DSH](docs/reports/dsh-migration.md) · [Codex CLI](docs/reports/codex-migration.md)
2. **流式存储与 Git。** Gear CDC 把文件流切成变长块，SHA-256 对象库复用未变化的内容，包括大型 packfile。HEAD、refs、对象、索引、启用的 hooks 与工作区文件随镜像保存。关联 worktree 可恢复成独立仓库。[流式引擎](docs/STREAMING-ENGINE.md)
3. **确定性工具翻译。** Codex 的单文件新增可转成原生 write；复合补丁保留为有序的单次 shell 操作，沿用原始调用 ID 与整组结果。反向迁移时，Pi 和 DSH 的编辑可由 Codex `exec_command` 表达。调用与结果配对、回放信封重建均无需模型推理。[内置工具方言规范](docs/BUILTIN-TOOL-DIALECTS.md)
4. **显式文件策略。** 按路径标记 `keep`、`rebuild`、`reference`、`omit`。流式 UTF-8 脱敏覆盖跨分块的凭据。恢复时写入缓存重建契约，显式在沙箱重建时再核验输入与输出哈希。[工作区策略](docs/WORKSPACE-POLICY.md)

## 实测数字与能力矩阵

![迁移成本、增量传输、内存与原生续写的实测范围](docs/assets/diagrams/benchmark-highlights.svg)

| 项目 | 实测结果与边界 |
|---|---|
| 四宿主编码 | **160/160 Replay**，十题 × 十六向。四源迁往 Codex、DSH、Pi 的同一题 **12/12 外部 Live**，首批工具 28/28 合法。Claude 目标端使用官方 CLI 和回环 Messages。 [逐路证据](benchmark/capabilities/four-harness-coding.json) |
| 热缓存 save + push | 本机回环，1 GiB 高熵文件、5,000 个小文件、256 轮。无改动 macOS/Linux x64 分别 293/212 ms；小改动加两轮 763/499 ms。每组各一次。 |
| 迁移推理开销 | 捕获、转换与传输合计 **0 次模型调用、0 Token**。模型在目标宿主继续工作时另行计量。 |
| HTTP 增量推送 | 已有 64 MiB 文件与 128 轮会话，追加两轮后发送 6 个 CAS 对象，共 **19,540 字节**；含协商数据的请求体为 **20,184 字节**。再次推送的对象字节为零。[传输计数器](benchmark/capabilities/distribution-registry.json) |
| 流式内存 | macOS x64 上，Pi 保存阶段采样到的进程树 RSS 峰值为 **224.95 MiB**。输入为 1 GiB 高熵文件及 2,000 轮、410,603,532 字节的原生日志。[压力测试](benchmark/capabilities/streaming-pressure.json) |
| 原生编码 | 10 个任务 × 9 个方向，**Replay 90/90**；同一任务覆盖九方向，**Live 9/9**。Live 首批 24 次调用的工具名和参数均合法。[编码验收](benchmark/capabilities/three-harness-coding.json) |
| 跨 OS 续写 | macOS x64 ↔ Linux x64，经 Registry、SSH、离线包完成 **36/36** 条异构续写。真实宿主执行原生工具，对端按脚本返回 HTTP 响应。[跨 OS 报告](docs/reports/cross-os-heterogeneous.md) |
| 导师分享 | **4/4** 次接收端首请求完整保留三条规则。首次实际写入全部遵守规则的结果为迁移组 **3/4**，原地 DSH 对照组 **1/2**。[逐次文稿核验](docs/reports/mentor-adherence.md) |

[完整能力矩阵](docs/MIGRATION-MATRIX.md) · [Context-Bench 选题与成绩](benchmark/README.md) · [办公文档与 Personal AI](docs/reports/office-and-personal.md)

Agent Go 使用 [MIT 许可证](LICENSE)。随仓库分发的 Context-Bench 题目与测试文件保留 [Apache-2.0 来源声明](benchmark/NOTICE.md)。
