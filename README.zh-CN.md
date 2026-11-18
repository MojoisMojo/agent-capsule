# Agent Go

[English](README.md) · [简体中文](README.zh-CN.md)

![电脑合上，事情接着做。Agent Go 穆夏风格产品概念](docs/product/assets/product-hero.jpg)

Agent Go 保存已经形成工作状态的 agent 会话，并在另一工作区、设备或 harness 中恢复。**Agent Migration** 是底层技术，**Agent Go** 是产品与 CLI 名称。

镜像包含对话历史、有效模型视图、工作文件、Git 状态、技能和选定的记忆资源。恢复后通过目标 harness 的正常会话与工具机制继续执行。迁移命令全程 **零模型调用**。

## 核心操作

| 命令 | 操作 |
| --- | --- |
| `plan` | 查看路径策略、逻辑/物理字节及预计新增 CAS 字节 |
| `save` | 将已持久化的 Pi 或 DeepSeek Harness 会话保存为 agent image |
| `load` | 恢复到全新工作区，可选择导入另一 harness |
| `fork` | 共享不可变对象，派生具有新会话身份的分支 |
| `sync` | 传输缺失对象，或持续跟踪已落盘的检查点 |
| `migrate` | 传输镜像并准备目标工作区；独立 CLI 可先捕获源会话 |
| `inspect` | 查看镜像元数据和捕获报告 |
| `rebuild` | 显式在 srt 中重建声明的缓存并验证指纹 |
| `store gc` | 用 `agent-go store gc --store "$STORE" --prune-incoming --dry-run` 预览，移除 `--dry-run` 后回收 |
| `store fsck / unlock` | 检查对象完整性与恢复陈旧引用锁 |

镜像使用 SHA-256 对象库、目录树、文件分块、原生日志分段和逐条消息视图。重复同步传输零对象字节。Git 快照保留 HEAD、objects、index、refs、reflog、活跃 hooks 和工作文件。Linked worktree 在目标恢复为独立仓库。

### 把审稿习惯交给学生

导师可以在对话中示范审稿顺序，让学生在自己的论文目录里沿用。下面的示例假设前三个完整轮次包含教学规则，私稿试改发生在后续轮次。

```sh
STORE="$HOME/.agent-go/reviews"
agent-go distill mentor --store "$STORE" --ref review-template --turns 1-3 --workspace-mode none
agent-go diff mentor review-template --store "$STORE"
agent-go audit-share review-template --store "$STORE" --deny-terms private-phrases.txt
agent-go bundle create review-template --store "$STORE" --public --deny-terms private-phrases.txt -o review.agb
agent-go inspect review.agb
```

把需要拦截的私有短语逐行写入 `private-phrases.txt`。公开分享门禁扫描可达祖先、原生日志、模型视图和跨块重组的文件，发现可疑密钥、个人路径、Git 远端、敏感文件名或无法检查的二进制内容时给出对象定位。要通过 Registry 分享，可以运行 `agent-go push review-template --store "$STORE" --to "$REGISTRY" --ref review --public --deny-terms private-phrases.txt`。

学生在已有项目旁收到 `review.agb` 后，执行以下命令。恢复回执里记录新会话身份、状态目录和已激活资源。

```sh
STORE="$HOME/.agent-go/received"
PAPER="$HOME/projects/student-paper"
agent-go bundle unbundle review.agb --store "$STORE" --ref review
agent-go load review --store "$STORE" --target dsh --attach "$PAPER" --on-conflict fail
```

选择 `skeleton` 并重复指定 `--include 相对路径`，可携带样式文件和校验脚本。`full` 按工作区原有的 Git 和路径策略保存，`none` 保留会话及选定技能。挂载冲突时，`fail` 中止，`backup` 将原件移入恢复状态目录，`skip-workspace` 保留接收方项目文件并激活可用技能。状态目录和项目应位于同一文件系统。检查增量包时，通过 `agent-go inspect review.agb --store "$STORE"` 提供包含基础镜像的 Store。

### 恢复 Codex CLI 会话

适配器读取官方 `@openai/codex@0.135.0` 已结束的 rollout。把 `ROLLOUT` 设为会话 JSONL 路径，在原项目目录执行保存。目标端使用回执中的独立 Codex 主目录，按接收者的提供商配置完成授权。

```sh
STORE="$HOME/.agent-go/images"
agent-go save --harness codex --session "$ROLLOUT" --workspace "$PWD" --store "$STORE" --ref checkpoint
agent-go load checkpoint --target codex --store "$STORE" --into "$PWD/../continued-codex"
receipt="$PWD/../continued-codex/recovery.json"
CODEX_HOME="$(jq -r .codexHome "$receipt")" codex -C "$(jq -r .workspace "$receipt")" resume "$(jq -r .sessionId "$receipt")"
```

[Codex 会话与工具转换](docs/reports/codex-migration.md) · [Office 文档和 Personal AI 验证](docs/reports/office-and-personal.md)

## 在你的 Agent 中安装

安装包包含已构建的 Pi 和 DSH 入口，以及迁移引擎。使用当前 harness 的原生包管理入口安装本项目目录。原生入口使用宿主运行时的 `node:sqlite` API，已在 Node.js 24 与 Bun 1.4.4 上验收。

### Pi

```sh
pi install /absolute/path/to/agentmigration
```

重启 Pi，在会话中输入 `/go help`。已验证 Pi 1.5.2 的扩展 API。

### DeepSeek Harness

```sh
dsh plugin --profile tui add /absolute/path/to/agentmigration
```

选择平时使用的 DSH profile，安装后重新打开对应 harness。DSH 自动安装 bundle，并把 `/go` 加入原生命令菜单。已验证 DSH `0.2.2-rc.3`，源码版本 `39163dd`。

### 保存与接着做

在两个 harness 的会话中，都可以使用下面的命令。

```text
/go plan
/go save paper
/go load paper /absolute/path/to/continued-paper
/go fork reviewer-response /absolute/path/to/reviewer-response
/go status
/go distill paper review-template --turns 1-3 --workspace-mode none
/go inspect review-template
/go audit-share review-template
/go diff paper review-template
/go load review-template --attach /absolute/path/to/student-project --on-conflict fail
/go store gc --dry-run
```

`save` 保存当前对话与工作区，同名保存会形成后续检查点。`load` 将已有镜像恢复到全新目录。`fork` 从当前正在工作的会话派生新分支，使用一个尚未占用的名称。Pi 直接打开恢复的会话，DSH 返回可在 Sessions 列表中打开的会话 ID。

默认镜像库为 `~/.agent-go/store`。含空格的路径请加引号。所有命令支持 `--store DIRECTORY`，`save` 与 `fork` 可通过 `--resources DIRECTORY` 额外保存资源目录。工作区指令和项目技能按目标 harness 的正常规则发现。复制到 `resources/` 的文件可在接收端资源加载器中配置使用，`/go load` 不会自动把任意资源目录加入加载器。全局扩展、技能和模型账户使用接收端配置。

### 带到另一台设备或另一个 Harness

```text
/go sync paper /shared/agent-go-store
/go load paper /absolute/path/to/continued --store /shared/agent-go-store
/go migrate paper /shared/agent-go-store /shared/prepared-agent
```

通过共享目录或文件传输工具把镜像库交给目标设备，然后在接收端使用 `/go load` 指向该镜像库。镜像会导入执行命令的 harness，支持 Pi ↔ DSH 转换。`/go migrate` 传输已保存的镜像并准备恢复目录，Pi 打印供 `pi --session` 使用的会话文件，DSH 将新会话加入 Sessions。给 `/go migrate` 添加 `--target pi` 或 `--target dsh` 可准备另一 harness 的原生文件。

### 继续使用原生编码工具

跨 harness 加载时，系统把已识别的内置文件、搜索和 Shell 历史转换为接收端工具。Pi 的文件参数使用 `path`，DSH 使用 `file_path`，Shell 超时单位和读取结果的行号排版也会对应转换。历史编辑以目标原生 `bash` 中的固定事务表示，保留源编辑器的匹配规则；重新执行这类事务需要工具 Shell 的 PATH 中提供 `node`。后续新编辑使用接收端公布的原生工具。

当前 Todo 状态会出现在交接说明中。没有接收端对应能力的源宿主操作保留为可读历史，并在 `recovery.json` 中审计。源原生日志另存为 `source-native.jsonl`。编码流程直接使用两端的原生工具，无需注册自定义桥接工具。[工具方言规范](docs/BUILTIN-TOOL-DIALECTS.md)

`load` 与 `migrate` 支持 `--target-tools read,bash,edit,write` 选择目标已公布的工具集合，以及用于方言调试的 `--no-tool-rewrite`。导入当前宿主时，原生 `/go` 自动发现其活跃工具并校验显式指定的名称；准备另一 harness 时使用指定或默认目标工具集。独立 CLI 也支持这两个参数；目标 profile 的工具集与默认值不同时，可用 `--target-tools` 指定。

[Pi 扩展使用说明](integrations/pi/README.md) · [DSH 插件使用说明](integrations/dsh/README.md)

## 独立 CLI

脚本化捕获和离线镜像操作可使用独立 CLI。安装 [Bun 1.4.4 或更新版本](https://bun.sh)，从本项目目录执行。

```sh
bun install
bun run agent-go --help
```

`agent-go` 是主入口，`agenti` 保留为兼容别名，已有 v1 镜像继续使用相同格式。

### 准备 harness 运行时

捕获通过 `--runtime` 使用已安装依赖的上游源码 checkout。以下版本已用于测试。

| Harness | 版本 | 源码提交 |
| --- | --- | --- |
| Pi | 1.5.2 | [90ed3e3](https://github.com/earendil-works/pi/tree/90ed3e3b14b58c48193a467e4d5af035570ce56d) |
| DeepSeek Harness | 0.2.2-rc.3 | [39163dd](https://github.com/deepseek-ai/deepseek-harness/tree/39163dd30f703a79079e2d2446545cff3c453738) |

在各上游 checkout 中运行 `bun install --ignore-scripts`。Pi 需要在其 `packages/ai` 目录生成模型数据。

```sh
bun catalog/generate.ts --strict --data-only
```

DSH 需要 Node、N-API 开发头和 C 编译器。从 DSH 源码根构建 session-lock addon。

```sh
node --import tsx native/system/scripts/build.ts --host-addon-only
```

### 保存与接续

先等待源会话 idle，并完成持久状态 flush。资源目录应覆盖当前会话使用的指令、技能、记忆文件或配置。

```sh
bun run agent-go save \
  --harness pi --runtime /path/to/pi \
  --session /path/to/session.jsonl \
  --workspace /path/to/project --resources /path/to/resources \
  --store /path/to/images --ref paper-agent

bun run agent-go load paper-agent \
  --store /path/to/images --into /path/to/restored
```

目标包含 `workspace/`、选定的 `resources/`、原生 `state/`、`view.json` 和 `recovery.json`。恢复描述提供会话 ID、接续路径、路径映射、凭据擦除数量和导入转换记录。

Pi 在恢复后的工作区中，使用 `pi --session` 指向记录的原生会话路径。DSH 将 JSONL persistence backend 指向恢复后的 `state/`，再按记录的 session ID 恢复。认证通过目标 harness 的正常配置提供。

DSH 捕获支持明文与 Zstandard 压缩的 v4 会话，Pi 使用 v3 会话。`--leaf ENTRY_ID` 选定 Pi 分支并保留完整树。`--view FILE` 接收包含 `messages` 数组的运行时导出视图，供跨 harness 投影使用。

## 派生与迁移

```sh
bun run agent-go fork paper-agent --store /path/to/images --ref experiment
bun run agent-go load experiment --store /path/to/images --into /path/to/experiment
```

将镜像同步到挂载的目标设备文件存储，仅复制缺失对象。

```sh
bun run agent-go sync paper-agent \
  --store /path/to/images --to /mounted/target/images --ref paper-agent
```

随着会话完成持久化检查点，持续捕获并同步版本。

```sh
bun run agent-go sync \
  --harness pi --runtime /path/to/pi \
  --session /path/to/session.jsonl --workspace /path/to/project \
  --resources /path/to/resources \
  --store /path/to/images --to /mounted/target/images \
  --ref paper-agent --watch --interval 1000
```

以下命令直接从 Pi 迁往 DSH。目标在接续时组装当前系统提示词和可执行工具，历史转换记录写入 `recovery.json`。

```sh
bun run agent-go migrate \
  --harness pi --runtime /path/to/pi \
  --session /path/to/session.jsonl --workspace /path/to/project \
  --resources /path/to/resources \
  --store /path/to/images --to /mounted/target/images \
  --into /mounted/target/continued --target dsh
```

## 跨设备分享检查点

在团队机器上启动 Registry。通过服务进程环境设置独立的读写令牌 `AGENT_GO_REGISTRY_WRITE_TOKEN` 和只读令牌 `AGENT_GO_REGISTRY_READ_TOKEN`。示例监听回环地址，配合 HTTPS 反向代理或 SSH 隧道使用。

```sh
bun run agent-go serve --store /srv/agent-go --host 127.0.0.1 --port 8787
```

发布端在 `AGENT_GO_REGISTRY_TOKEN` 中设置读写令牌，接收端使用只读令牌。`pull` 将镜像存入本地 Store，`clone` 还会恢复到新目录。也可以在 Pi 或 DSH 中选择同一 Store，用 `/go load paper-agent ./continued` 打开已拉取的会话。

```sh
bun run agent-go push paper-agent --store ./images --to https://agents.example.org --ref paper-agent
bun run agent-go pull paper-agent --from https://agents.example.org --store ./images
bun run agent-go clone paper-agent --from https://agents.example.org --store ./images --into ./continued
```

两台机器之间已有 SSH 登录时，将 `agent-go` 和 Bun 放在远端登录环境的 PATH 中。以下命令依次演示推送、在对端恢复、从对端拉取。原生 `/go sync` 和 `/go migrate` 的目标 Store 参数也接受 SSH URI。

```sh
bun run agent-go sync paper-agent --store ./images --to ssh://laptop/srv/agent-go --ref paper-agent
bun run agent-go migrate paper-agent --store ./images --to ssh://laptop/srv/agent-go --into /home/me/continued
bun run agent-go sync paper-agent --from ssh://laptop/srv/agent-go --store ./images --ref paper-agent
```

离线分享时，先发送完整包。下一次保存后，针对接收方已有的镜像制作增量包。保存基础镜像的 SHA 或为它保留独立 ref。

```sh
bun run agent-go bundle create paper-agent --store ./images -o paper.agb
bun run agent-go bundle create revision-two --store ./images --base paper-agent -o updates.agb
bun run agent-go bundle unbundle paper.agb --store ./received --ref paper-agent
bun run agent-go bundle unbundle updates.agb --store ./received --ref paper-agent
```

网络传输和包导入在更新 ref 前校验对象图。`--expected absent` 表示只允许新建，指定旧根 SHA 可固定更新条件。连接中断后重试会复用已收全的对象。[Registry、SSH 和 Bundle 协议](docs/REGISTRY-PROTOCOL-V1.md)

## 验证迁移

保存大型工作区前，先查看文件选择范围。

```sh
bun run agent-go plan --workspace /path/to/project --large-file-bytes 67108864
```

`plan` 报告路径分类、匹配规则、逻辑/物理分配和大文件。工作区策略支持 `keep`、`rebuild`、`reference` 和 `omit`。增加 `--estimate-cas --store /path/to/images` 后，按实际脱敏与 CDC 管线扫描，预计新增工作区/资源 CAS 字节，写入对象数量为零。两个 harness 均支持 `/go plan --estimate-cas`。文件使用有界缓冲区与 256KiB–4MiB 内容定义分块处理。[工作区策略](docs/WORKSPACE-POLICY.md) · [流式引擎设计](docs/STREAMING-ENGINE.md)

```sh
bun run agent-go rebuild --recovery /path/to/restored/recovery.json --sandbox
bun run agent-go store fsck --store /path/to/images
bun run agent-go store unlock paper-agent --store /path/to/images
```

Load 生成带锁文件和产物指纹的重建契约。显式 rebuild 在 srt 中限定可写路径、关闭网络，并校验产物。Reference 资产记录预期路径、大小、SHA-256 与离线处理方式。稀疏文件分别展示逻辑大小和物理分配。原生包验收使用 Node.js 24，其内置 SQLite 支持存储锁与恢复。独立 CLI 使用 Bun 1.4.4 或更新版本。

测试通过真实 Pi 和 DSH loop 创建会话，使用 CLI 保存并恢复到新目录。在显式路径映射后比较下一轮 HTTP payload，并执行实际修改文件的工具。覆盖 compaction、历史分支、fork、异构导入、Git/worktree、对象损坏、路径边界、凭据擦除和增量同步。

```sh
bun run check
AGENT_GO_PI_RUNTIME=/path/to/pi \
AGENT_GO_DSH_RUNTIME=/path/to/deepseek-harness \
bun run test
```

项目维护的 benchmark 按公开规则，从 Letta Context-Bench 文件系统套件中选出最简单和最难各 10 题。覆盖 Pi → Pi、DSH → DSH 及两个异构方向。确定性 replay 检查请求与状态保留，live 实验另行记录原题在迁移前后的答案。[基准、选择依据与结果](benchmark/README.md)

2026-11-15 的验收中，**replay 80/80 条迁移检查通过，live 80/80 条迁移检查通过**。原题答案精确匹配为原地续写 **34/40**、恢复后 **71/80**。其中一题提高调查请求预算后重跑，首次尝试仍保留在记录中。本轮新增 srt 隔离后，完整 replay 再验 **80/80**，回归套件 **37 项测试、132 个断言通过**，TypeScript 检查通过。模型生成的 compute 程序通过 srt 启动，拒绝探针及后端缺失失败检查均通过。

2026-11-17 的能力矩阵与文件预检增量通过 **43项测试、156个断言**、TypeScript 检查，以及 Pi 和 DSH 原生 `/go plan` 验证。100 GiB 稀疏文件案例验证元数据预检与选文件规则。[能力矩阵及实测范围](docs/MIGRATION-MATRIX.md)

流式规模验收分别记录 1GiB 工作区、2,000 轮迁移、Pi/DSH 各 10,000 轮投影、CDC 文件头插入和沙箱缓存恢复。报告包含源码 hash、进程树采样 RSS、耗时、物理分配、传输字节与原生发行包检查。[流式验收证据](benchmark/capabilities/streaming.json)

[原生编码基准](benchmark/native-coding/README.md)维护十个软件维护项目，覆盖 Pi/DSH 四条迁移路径，分别记录 Replay 与 Live。基准按目标实际 Schema 校验工具调用，在 srt 内运行测试，并核对 Git 暂存与工作区状态。独立的 1,000 轮探针在 768MiB 进程树 RSS 门限下验证原生 `/go save`、`/go load` 与立即再次保存；内存统计包含上游 SDK 持有的历史数组。

## 技术报告

- [Pi 上的 Agent Migration](docs/reports/pi-migration.md)
- [DeepSeek Harness 上的 Agent Migration](docs/reports/dsh-migration.md)
- [跨设备、跨 harness 的 Agent Migration](docs/reports/cross-platform-migration.md)
- [内置工具方言与转换契约](docs/BUILTIN-TOOL-DIALECTS.md)

## 把已经进入状态的 AI 工作带走

赶车时，论文改到一半也能带到下一台设备继续。想换 AI 工具时，把已经确认的术语、反馈和工作文件一起带过去。导师调顺的写作起点，也能交给学生派生自己的版本。

[面向用户的产品说明](docs/product/README.md)与[穆夏风格产品概念页](docs/product/index.html)通过手机、笔记本和导师协作场景介绍这些动作与收益。页面展示产品交互概念，当前可使用的入口为上述原生命令和 CLI。

## 许可证

Agent Go 使用 MIT 许可证。随项目维护的 Letta Context-Bench 问题与合成文件使用 Apache-2.0，原始许可和来源见 [benchmark/NOTICE.md](benchmark/NOTICE.md)。
