[English](README.md) | [简体中文](README.zh-CN.md)

<div align="center">
  <img src="docs/assets/logo-mark.svg" width="72" height="72" alt="Capsule 标志">
  <h1>Capsule</h1>
  <p><strong>有状态 AI Agent 的 <code>docker commit</code> —— Skill 靠手写，Capsule 靠实战沉淀。</strong></p>
  <p>将任意正在工作的 <strong>Claude Code</strong>、<strong>Codex CLI</strong>、<strong>DeepSeek Harness</strong> 或 <strong>Pi</strong> 会话——连同对话上下文、工具调用轨迹、已激活技能与未提交的 Git 改动——一键封装为内容寻址的 <strong><code>.capsule</code></strong>。无论是换电脑续写、遇到 429 限流紧急切换 Harness，还是把调教好的工作流挂载到队友仓库，全程消耗 <strong>0 个大模型 Token</strong>。每份归档均经 SHA-256 Merkle 图校验与分享前安全审计。</p>
  <p><code>npm i -g agent-capsule</code> · <code>0 LLM Tokens</code> · <code>4 大宿主 · 16 条路径</code> · <code>CAPSULE1 / Gear-CDC</code> · <a href="LICENSE">MIT</a></p>
  <p><a href="docs/product/index.html">Capsule Hub</a> · <a href="docs/MIGRATION-MATRIX.md">能力验证矩阵</a> · <a href="docs/REGISTRY-PROTOCOL-V1.md">Registry 与归档协议</a> · <a href="docs/BUILTIN-TOOL-DIALECTS.md">工具方言编译器</a></p>
</div>

<p align="center">
  <img src="docs/assets/diagrams/capsule-hero-concept.svg" width="1080" alt="An Agent Inside a Capsule — 在 Claude Code、Codex CLI、DeepSeek Harness 与 Pi 之间自由迁移">
</p>

<p align="center"><picture>
  <source media="(max-width:552px)" srcset="docs/assets/demos/demo-hero-relay-compact.svg">
  <img src="docs/assets/demos/demo-hero-relay.svg" width="840" alt="Claude Code 遭遇 HTTP 429 后通过 cap eject 零 Token 接力至 Codex CLI、Pi 与 DeepSeek Harness">
</picture></p>

---

## 从 `SKILL.md` 到 `.capsule`

`SKILL.md` 就像 `Dockerfile`：用静态文本描述如何从零冷启动一个会话；而 **`.capsule`** 就像 `docker commit`：把经历过 50 轮真实排查、人工纠偏、排除错误分支、加载专属技能并带有暂存区改动的**热态 Agent** 直接封存，随时在毫秒级内 `open`、`eject` 或 `fork`，零模型调用。

<p align="center">
  <img src="docs/assets/diagrams/skill-vs-capsule.svg" width="1080" alt="SKILL.md (= Dockerfile) 与 WORKFLOW.capsule (= docker commit) 对比图">
</p>

| 维度 | 静态技能 (`SKILL.md`) | 原始聊天记录导出 | Capsule (`.capsule`) |
|---|---|---|---|
| **系统类比** | `Dockerfile`（静态冷配方） | 终端滚动日志文本 | `docker commit` + `git push` |
| **实战反馈与品味沉淀** | 需人工总结并反复改写提示词 | 纯文本堆砌，丢失工具调用配对 | 完整保留有序轮次、配对工具结果与生效技能 |
| **跨 Harness 续写执行** | 需在每个 CLI 重新配置环境 | 手动粘贴上下文并重跑探索 | 确定性 AST 方言编译，打通 4×4 共 16 条路径 |
| **Git 暂存区与未提交改动** | 不包含 | 不包含 | 精确保存 `HEAD`、暂存区与脏工作树（或安全 `--attach`） |
| **迁移过程 Token 消耗** | 复制免费，但每次冷启动重烧预热 Token | 让模型总结会消耗 Token 且丢失细节 | **全程 0 次模型请求、0 Token** |
| **隐私与未公开稿件剥离** | 手动挑文件打包 | 逐行人工脱敏 | 按轮次提炼 (`distill`)、`.capsuleignore` 与 `audit-share` 闭包审计 |

---

## 30 秒快速上手

使用 Node.js 22+ 或 Bun 1.4+ 全局安装 **`agent-capsule`**（同时提供主命令 **`capsule`** 与三字母极速别名 **`cap`**，并静默兼容旧命令 `agent-go` / `agenti`）：

```sh
npm i -g agent-capsule
```

### 桌面端原地换工具

首次使用时，用 DSH Desktop 自带的 `dsh` 给桌面 profile 安装 Capsule，然后重新打开 App。

```sh
dsh plugin --profile desktop add agent-capsule
```

在 Codex Desktop 等当前一轮结束，在项目根目录执行：

```sh
cap sessions
cap eject --to dsh
```

如果 DeepSeek Harness Desktop 正打开这个文件夹，新会话会自动出现在左侧 Sessions，标题取自你的第一句提问。点击即可续聊。插件发布侧栏更新后，终端显示会话 ID 和 `registered`。如果 App 已关闭，终端显示 `queued`，插件会在下次启动时登记。

需要先留一个检查点，可以分两步执行 `cap pack` 和 `cap open --to dsh`。用 `cap pack --pick 1` 选列表序号，也可以用会话 ID 前缀。列表展示关联 Git worktree、对话预览和跳过原因。原地切换保留当前文件；如果会话来自另一棵有独立修改的 worktree，请核对列表里的目录。

用 `cap switch --to pi`、`cap switch --to codex` 或 `cap switch --to claude` 切到其他宿主。用 `cap open --to pi --into ../continued` 把文件直接恢复到新目录根下。用 `cap open --to pi --isolated-state` 把会话和工作区留在独立恢复目录。脚本可使用 `--json`。

使用离线发行包安装同样只需一行：`npm i -g ./agent-capsule-1.0.0.tgz`（或 `bun add -g ./agent-capsule-1.0.0.tgz`）。随时运行 `cap doctor` 检查本地对象库（`${CAPSULE_HOME:-~/.capsule}/store`）状态。传入 `-o` 可直接导出便携单文件 `.capsule`：

```sh
cap pack -o my-work.capsule
cap open my-work.capsule --to pi
```

### 10 秒从 Capsule Hub 挂载预热胶囊

一行命令拉取已沉淀四轮实战审校品味与专属技能的 **Starter Capsule**，无损挂载到你现有的本地项目目录（默认遇到同名文件冲突立即保护停机）：

```sh
python3 -m http.server 8000 --bind 127.0.0.1 --directory docs/product
cap open http://127.0.0.1:8000/hub/systems-paper-reviewer.capsule --attach ./my-paper --to claude
```

[Capsule Hub](docs/product/index.html#starters) 内置三款官方起步胶囊：`systems-paper-reviewer.capsule`、`tdd-bug-hunter.capsule` 与 `safe-refactor-architect.capsule`。[静态 Hub 协议说明](docs/STATIC-HUB.md)

### 原生 `/capsule` 与 `/cap` 插件命令

在 **Pi** 或 **DeepSeek Harness** 中安装原生插件后，无需退出会话界面即可直接打包、预检或弹射切换（同时兼容 `/go` 别名）：

```sh
pi install "$PWD"
dsh plugin --profile tui add "$PWD"
```

```text
/cap plan
/cap pack checkpoint
/cap eject --to codex
/cap status
```

### 无需模型账号的离线沙箱体验

在仓库根目录或解压后的发行包根目录直接运行以下命令块。脚本会构造一轮完整的 Codex 0.135.0 会话，依次完成打包、同构恢复、分支 `fork`、跨宿主 `eject` 到 Pi、提炼不含私密笔记的 `review.capsule`，并安全挂载到已有论文目录供 DeepSeek Harness 接手：

<!-- quickstart:begin -->
```sh
DEMO="$(mktemp -d "${TMPDIR:-/tmp}/capsule.XXXXXX")"
bun examples/quickstart/setup.ts "$DEMO"
cap pack checkpoint --harness codex --session "$DEMO/rollout.jsonl" --workspace "$DEMO/project" --store "$DEMO/store"
cap open checkpoint --store "$DEMO/store" --into "$DEMO/restored" --to codex
cap fork checkpoint --store "$DEMO/store" --ref experiment
cap eject experiment --store "$DEMO/store" --to "$DEMO/peer" --into "$DEMO/pi" --target pi
cap distill checkpoint --store "$DEMO/store" --ref review --turns 1 --workspace-mode skeleton -o "$DEMO/review.capsule"
cap open "$DEMO/review.capsule" --store "$DEMO/peer" --attach "$DEMO/paper" --to dsh --on-conflict fail
```
<!-- quickstart:end -->

---

## 三大核心工作流

### 1. 四宿主限流故障转移（429 紧急弹射）

当 **Claude Code** 在改代码途中遭遇 `HTTP 429` 且工作区留有未提交改动时，`cap eject --to codex` 会精确捕获已校验的未回答请求、脏工作树与生效指令，以 **0 迁移 Token** 直接编译为 **Codex CLI**、**Pi** 或 **DeepSeek Harness** 的原生可续写状态，下一轮立即调用目标宿主的原生工具（`apply_patch`、`edit`/`write`、`bash`）。[终端实录文字稿](docs/assets/demos/README.md#capsule-hero-relay) · [跨宿主接力报告](docs/reports/tri-harness-relay.md)

### 2. 亚秒级跨设备热同步

合上笔记本，通过 HTTP Registry 或 SSH（`ssh://user@host/abs/store`）只传缺失的 SHA-256 数据块。在包含 **1 GiB 高熵大文件 + 5,000 个源文件 + 256 轮对话**的工作区上，基于 SQLite stat-cache 与 Gear-CDC，Apple Silicon 实机无改动 `cap save` + `cap push` 仅需 **127 ms**（macOS x64 `293 ms`，Linux x64 `212 ms`），修改单文件并追加两轮仅需 **353 ms**（1 GiB 大文件重读字节数为 `0 B`）。

```sh
cap push checkpoint --store "$DEMO/store" --to "$REGISTRY" --ref checkpoint
cap pull checkpoint --from "$REGISTRY" --store "$DEMO/received" --ref checkpoint
cap open checkpoint --store "$DEMO/received" --into "$DEMO/desk" --to pi
```

<p align="center"><picture>
  <source media="(max-width:552px)" srcset="docs/assets/demos/demo-hot-sync-compact.svg">
  <img src="docs/assets/demos/demo-hot-sync.svg" width="840" alt="1 GiB 工作区基于热 stat-cache 的亚秒级 cap save 与 cap push">
</picture></p>

[终端实录文字稿](docs/assets/demos/README.md#capsule-hot-sync) · [Registry、SSH 与 `.capsule` 帧格式](docs/REGISTRY-PROTOCOL-V1.md)

### 3. 导师到学生的 `.capsule` 品味提炼与分享

只保留你调教好审稿或架构品味的教学轮次（`--turns 1-2`），通过 `--workspace-mode skeleton` 剥离未发表私稿，使用 `cap audit-share` 扫描整个可达对象图确保零凭据与零敏感词残留，生成单文件 `teaching.capsule`（8 字节魔数 `CAPSULE1`，同时向后兼容读取 `.agb`）。学生或队友拿到后用 `cap open teaching.capsule --attach ./my-paper` 一键挂载到自己的文稿目录：

```sh
cap distill checkpoint --store "$DEMO/store" --ref teaching --turns 1 --workspace-mode skeleton -o "$DEMO/teaching.capsule"
cap audit-share "$DEMO/teaching.capsule"
cap open "$DEMO/teaching.capsule" --store "$DEMO/peer" --attach "$DEMO/paper" --to pi --on-conflict fail
```

<p align="center"><picture>
  <source media="(max-width:552px)" srcset="docs/assets/demos/demo-mentor-capsule-compact.svg">
  <img src="docs/assets/demos/demo-mentor-capsule.svg" width="840" alt="提炼教学轮次导出 review.capsule、零发现通过审计并挂载至学生文稿">
</picture></p>

[终端实录文字稿](docs/assets/demos/README.md#capsule-mentor-distill) · [提炼、审计与安全挂载规范](docs/WORKFLOW-SHARING.md)

---

## 系统架构

<p align="center">
  <img src="docs/assets/diagrams/architecture-overview.svg" width="1080" alt="Capsule 内部架构：SHA-256 Merkle 对象图与 4x4 工具方言编译器">
</p>

1. **Prompt-View 等价性与双平面会话表示。** 每个 Capsule 同时保存无损原生会话日志（用于同宿主恢复分支树、压缩边界与原生元数据）和规范化 Prompt-View 中间表示。等价性在工作区路径重绑后的下一次真实出站 HTTP 请求载荷上逐字段核验。[Pi](docs/reports/pi-migration.md) · [DSH](docs/reports/dsh-migration.md) · [Codex CLI](docs/reports/codex-migration.md)
2. **Gear-CDC 流式分块与源端 Stat Cache。** 文件流经内容定义滚动哈希切分为变长块并写入 zstd 压缩的 SHA-256 对象库；即便面对 1 GiB 高熵文件与 2,000 轮（`410.6 MB`）原生日志，采样进程树峰值 RSS 依然稳定在 **~225 MiB**。防竞争 `(ino, size, mtimeNs, ctimeNs)` 缓存索引避免重复读取未变文件。[流式存储引擎](docs/STREAMING-ENGINE.md)
3. **4×4 工具方言与签名思考块编译器。** 在 **Claude Code**、**Codex CLI**、**DeepSeek Harness** 与 **Pi** 之间确定性改写历史工具调用及配对结果（`apply_patch` ↔ `Edit`/`Write`/`bash`、`exec_command` ↔ `Bash`），同宿主恢复时完整保留加密签名 `thinking` 块，跨宿主迁移时自动剥离/适配回放信封。[工具方言规范](docs/BUILTIN-TOOL-DIALECTS.md)
4. **显式工作区策略与可验证重建契约。** 支持 `.capsuleignore` 与 `.capsule-policy.json`（并向后兼容 `.agentgo*`）将路径声明为 `keep`、`rebuild`、`reference` 或 `omit`，提供跨分块流式凭据脱敏与显式哈希校验的 `cap rebuild --sandbox`。[工作区策略](docs/WORKSPACE-POLICY.md)
5. **`srt` 操作系统沙箱与分享审计。** 缓存重建与验证套件全程运行在 OS 级 Seatbelt / bubblewrap（`@anthropic-ai/sandbox-runtime`）沙箱内，默认拒绝外网与越界写入；`cap audit-share` 在公开导出前对全部可达对象执行凭据与自定义词表扫描。

---

## 实测指标与能力矩阵

<p align="center">
  <img src="docs/assets/diagrams/benchmark-highlights.svg" width="1080" alt="Capsule 实测传输开销、内存上限与四宿主能力矩阵">
</p>

| 评测维度 | 实测结果与硬件范围 |
|---|---|
| **四宿主编码矩阵** | **160 / 160 Replay**（10 道编码题 × 16 个有序方向，覆盖 Claude Code、Codex CLI、DSH、Pi）+ **12 / 12 Live** 真实付费模型续写（首批 28/28 工具调用符合目标 schema）。[回执](benchmark/capabilities/four-harness-coding.json) |
| **1 GiB 热同步 (`save + push`)** | 1 GiB 高熵文件 + 5,000 个小文件 + 256 轮：`macOS arm64` 无改动 **127 ms** / 追加两轮 **353 ms**；`macOS x64` **293 ms** / **763 ms**；`Linux x64` **212 ms** / **499 ms**；大文件重读 **0 B**。[回执](benchmark/capabilities/warm-trials.json) |
| **迁移模型开销** | `pack`/`save`、`open`/`load`、`fork`、`eject`/`migrate`、`sync`、`distill`、`push`、`pull`、`clone` 全程 **0 次模型调用、0 Token**。 |
| **HTTP 增量传输体积** | 64 MiB 文件 + 128 轮基线后追加两轮，仅上传 6 个 CAS 对象共 **19,540 B**（含协商请求体总计 **20,184 B**）；重复推送上传 **0 B**。[回执](benchmark/capabilities/distribution-registry.json) |
| **流式内存上限** | 1 GiB 高熵数据 + 2,000 轮（`410.6 MB` JSONL）场景下，进程树 25 ms 采样峰值 RSS 为 **224.95 MiB**（受 768 MiB 看门狗约束）。[回执](benchmark/capabilities/streaming-pressure.json) |
| **跨 OS 与跨架构互通** | `macOS ↔ Linux` 经 `.capsule`/`.agb`、HTTP Registry 与 SSH 完成 **36 / 36** 原生工具异构续写，并实机验证 `darwin-arm64` 与 `x64 ↔ arm64` 对象图双向互通。[跨 OS 报告](docs/reports/cross-os-heterogeneous.md) |
| **导师品味保留度** | **4 / 4** 次接收端首请求完整保留全部 3 条教学规则；**3 / 4** 次迁移后续写在首次编辑中全部命中。[依从性报告](docs/reports/mentor-adherence.md) |

完整的 SHA-256 证据绑定矩阵详见 **[`docs/MIGRATION-MATRIX.md`](docs/MIGRATION-MATRIX.md)**（[Context-Bench 评测集](benchmark/README.md) · [办公文档与 Personal AI 报告](docs/reports/office-and-personal.md)）。

Capsule（`agent-capsule`）采用 [MIT 许可证](LICENSE) 开源；随附的 Context-Bench 评测题与夹具保留 [Apache-2.0 来源声明](benchmark/NOTICE.md)。
