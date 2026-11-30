<div align="center">
  <p>简体中文 · <a href="README.md">English</a></p>
  <img src="docs/assets/logo-mark.svg" width="64" height="64" alt="Agent Capsule">
  <h1>让你的 Agent，在不同 Harness 之间自由流转！</h1>
  <p>不必重讲上下文，不必丢掉做了一半的工作，在 DeepSeek Harness、Codex、Pi 和不同设备之间接着聊。</p>
  <p>
    <a href="https://www.npmjs.com/package/agent-capsule"><img src="docs/assets/readme/package.svg" alt="agent-capsule 安装包"></a>
    <a href="LICENSE"><img src="docs/assets/readme/license.svg" alt="MIT 许可证"></a>
    <a href="docs/MIGRATION-MATRIX.md"><img src="docs/assets/readme/harnesses.svg" alt="主要支持 Codex、DSH 和 Pi"></a>
  </p>
  <img src="docs/assets/readme/zh/hero-v3.webp" width="920" alt="同一次数据集构建任务，在桌面和手机上的不同聊天窗口中接力">
</div>

<br>

<div align="center">
  <h2>有 Capsule，不再被机器困住了</h2>
  <p>你去哪，Agent 去哪，不用再守着机器等结果。</p>
  <img src="docs/assets/readme/zh/scene-1-mobility.webp" width="920" alt="小伙伴来喊小姚吃烧烤。她把数据集管线交给服务器，从手机上看下一批分片的进度。">
</div>

<br>

<div align="center">
  <h2>逃离 GPT 大作战</h2>
  <p>模型和 Harness 变笨了？带着历史对话和好不容易磨合出来的默契，换个窗口接着聊。</p>
  <img src="docs/assets/readme/zh/scene-2-escape.webp" width="920" alt="小姚帮小杜把 Codex 里的系统安全讨论带到 DeepSeek Harness，从刚才的问题继续。">
</div>

<br>

<div align="center">
  <h2>技能的传授！</h2>
  <p>“可以用一下你的 Agent 吗？”把亲手教会它的经验传给队友，Skill 也能接着长。</p>
  <img src="docs/assets/readme/zh/scene-3-mentor.webp" width="920" alt="小杜把旧 Skill 和后来调试新管线的经验一起装进胶囊，交给实习生小邹。">
</div>

---

## Agent Capsule 是什么？

**Agent Capsule** 能把你在一个 Agent Harness 中的会话和工作状态打包成可携带、可分享的**胶囊镜像（`.capsule`）**。刚聊到哪一句、调用过哪些工具、代码改到了哪一版、项目用到了哪些 Skill，都可以一起带走。

- **换机器，继续干。** 在笔记本上打包，去工作站或云服务器打开。像小姚的数据集管线一样，只要任务保存了检查点，就能在那儿从上一个分片继续，也可以通过手机端跟进。
- **换 Harness，接着聊。** 遇到限流，或想换个模型润色论文，就带上历史对话、未提交的改动和讨论过的约定，在目标 Harness 继续。迁移本身消耗 **0 个模型 Token**。
- **像传文件一样分享 Agent。** 把磨合好的一套审稿或调试方法提炼成一个文件，发给朋友、队友或学生。对方挂到自己的项目里，就能用自己的材料接着做。

**平台支持现状：** 目前主要支持 **Codex、DeepSeek Harness（DSH）和 Pi**，即将全面支持 **Claude Code** *(上方主视觉图中已展示预览界面)*。各宿主已验证的版本、路线和场景见[迁移能力矩阵](docs/MIGRATION-MATRIX.md)。

## 为什么要做 Agent Capsule？

在 `SKILL.md` 之后，什么才是真正可积累、可演进的 Agent 形态？

从零手写一份好 Skill 很难，在别人写好的静态 Skill 上改出自己的工作方式，往往更难。回想一次配合得最好的工作：你打开一个 Session，也许从零开始，也许带着一份初始 Skill。在解决具体问题的几十轮对话里，你补充背景，纠正一次误解，拿出一个反例，再告诉它哪种结果才算好。到后来，它知道你为什么放弃第一个方案，也记得你最在意哪一处细节。

**我们认为，Harness 中一个围绕特定任务、经过长期对话与反馈微调的 Session，才是真正的 Agent。** 它和 Skill 一样，凝聚了一个人的经验、约束与审美。会话还留下了这些判断是怎样形成的：哪句反馈改变了做法，哪次试错给一条规则划出了边界。这些细节很难靠手写规则或自动摘要完整描摹，而且还会随下一次实战继续生长。

因此，我们提出了 **Agent Capsule**。如果把静态的 `SKILL.md` 比作 `Dockerfile`，那么一枚 **`.capsule` 就像围绕 Session 状态做的一次 `docker commit`**：挑在 Agent 已经学会你怎样工作的那一刻，把会话、工具轨迹、Skill 和工作区一起封存。这个 Agent 可以跨 Harness 流转，也可以像镜像一样跨设备分发。更重要的是，**一人培养，多人使用，每个人还能接着培养**。学生接过导师的 Agent 后，可以沿用已有的审稿习惯，也可以用自己的论文和反馈，把它培养出新的判断。

**Agent Capsule 也许才是 Skill 真正该有的动态形态。**

## 安装

### 一句话让你的 Agent 自动安装（推荐）

把下面这句话直接发给你正在使用的 **Codex**、**DeepSeek Harness**、**Pi** 或 **Claude Code**：

> 请帮我运行 `npm install -g agent-capsule` 全局安装 Capsule，接着执行 `cap setup --json` 和 `cap doctor --json` 自动配置本机已安装的 Harness（Codex、DeepSeek Harness 桌面版、Pi、Claude Code），确认 `store.valid` 通过后，告诉我是否需要重启已打开的桌面端或 Pi 窗口。

完整的非交互回退规范（Node.js 22+ / Bun 1.4+ 环境检测、`EACCES` 用户目录前缀安装及 `npmmirror` 镜像回退）见 [INSTALL.md](INSTALL.md)。

下方使用指南以当前仓库版本实测。下一版 npm 发布前，要使用更新后的 Codex Skill 和桌面续聊修复，请在本仓库根目录运行 `bun run dev:install`。[本机安装说明](INSTALL.md)

### 单独为一个工具安装

| 常用工具 | 启用方法 |
| --- | --- |
| DeepSeek Harness 桌面版 | 打开「插件 → 添加插件」，输入 `agent-capsule`，在 **desktop** 配置中启用。 |
| Pi | 运行 `pi install npm:agent-capsule`，然后重启 Pi。 |
| Codex | 在 DSH 或 Pi 中输入 `/cap setup`，也可以安装 CLI 后运行 `cap setup --skills`。新开一个 Codex 对话即可使用 Skill。 |
| 终端 | 准备好 Node.js 22+ 和 npm，运行 `npm install -g agent-capsule`，再依次运行 `cap setup`、`cap doctor`。 |

即使终端里找不到宿主的可执行命令，安装程序也会检查本机配置。如果提示 DSH 桌面配置被锁定，请先退出 DSH，运行 `cap setup --dsh-desktop`，再重新打开。

## 使用指南

### 在 DeepSeek Harness 中使用

**接过在 Codex 或 Pi 做到一半的项目。** 在 DSH 聊天框输入 `/cap` 或 `/cap recent`，按标题和目录找到刚才的对话。要接第一条就输入 `/cap grab 1`。知道目录时，也可以用 `/cap grab "~/work/paper draft"` 接过其他宿主在该目录最近完成的会话。看到导入成功的回复后，在左侧展开对应工作区，点开新会话即可续聊。侧栏会实时刷新，下一次编辑直接作用于原项目文件。

<p align="center"><img src="docs/assets/readme/zh/usage-dsh-grab.webp" width="920" alt="DSH 显示最近的 Codex 论文会话及项目目录，输入框中已填入 /cap grab 1"></p>

**把磨合好的会话存成文件。** 等当前轮次结束，输入 `/cap export my-reviewer`。Capsule 提取选定的对话和工作区骨架，分享审计通过后写入 `~/Desktop/my-reviewer.capsule`。发给队友前，再读一遍保留的对话，确认其中的私密内容也适合分享。要为自己连同项目文件一起备份，可以用下方的 CLI 打包命令。

**把队友的胶囊挂到自己的项目。** 在 DSH 中打开**接收方的项目**，在这个项目的聊天框输入 `/cap grab ~/Downloads/team-agent.capsule`。导入的历史会成为该项目下的新会话，随包的模板文件也会挂载在这里。如果已有文件发生冲突，挂载会中止，方便先检查差异。

**把当前 DSH 会话交给另一个工具。** 输入 `/cap eject --to codex` 或 `/cap eject --to pi`。项目目录保持原位；按聊天框返回的指引，在接收端打开新登记的会话即可。

<p align="center"><img src="docs/assets/readme/zh/usage-dsh-share.webp" width="920" alt="在 DSH 聊天框导出工作流，查看分享审计和桌面文件回执"></p>

### 在 Codex Desktop 和 CLI 中使用 Capsule Skill

在要继续工作的项目里打开 Codex。可以直接写 `$cap` 或 `$capsule`，也可以在自然语言中点名 Capsule。四种常见说法对应不同的结果：

| 在 Codex 里这样说 | 接下来去哪儿找 |
| --- | --- |
| **“$cap 把当前对话和工作区转去 DeepSeek Harness。”** | Capsule 保存到上一轮已完成的工作，自动略过这句转交请求。DSH 桌面端和插件运行时，在同一项目的左侧栏点开导入会话即可。如果回复显示 **queued**，打开 DSH 并启用插件，待会话登记后再点开。 |
| **“$capsule 把刚才在 Pi 聊的这个项目接到 Codex。”** | Skill 会去指定宿主查找该项目最近的会话；也可以把来源换成 DSH。接回来的历史会成为这个项目下的一条新 Codex 对话。 |
| **“请用 Capsule 把当前会话保存到桌面。”** | 得到包含对话和选定工作区文件的私有快照。回复会给出文件位置，默认是 `~/Desktop/my-work.capsule`。要发给别人，先选出要传授的轮次，再做分享审计。 |
| **“$cap 把 ~/Desktop/team-agent.capsule 挂载到当前项目。”** | 当前目录就是接收项目。归档中的会话会出现在一条新的 Codex 对话里；如有文件冲突，Capsule 会指出路径并中止挂载。 |

**导入后在哪儿续聊？** 在 Codex Desktop 里选中对应项目，再从会话列表打开刚导入的对话。若仍看到旧列表，重新打开项目即可刷新。在 CLI 里，进入同一项目，用回复中的新会话 ID 运行 `codex resume SESSION_ID`。原来的聊天窗口会保留。

**什么时候发起交接？** 完成至少一轮实际工作后，再请 Capsule 接力。读取 Skill、查看会话、改正输错的 Capsule 参数都可以在交接这一轮完成。如果 Agent 在这一轮还修改了项目文件，请等它回复完，再单独发一条交接请求，这样改动和解释能一起带走。

<p align="center"><img src="docs/assets/readme/zh/usage-codex.webp" width="920" alt="左侧 Codex CLI 输入转交请求，右侧 DSH 工作区已选中导入的论文会话"></p>

### 在 Pi 中使用

装好扩展后，在 Pi 里输入 `/cap`，按编号、标题和目录选中会话，再用 `/cap grab 1` 接过第一条。Pi 会切换到导入的会话，工具也会在对应项目中工作。如果取消切换，可以从 Pi 的 `/resume` 重新打开。

分享当前会话时用 `/cap export my-reviewer`，通过审计的文件位于 `~/Desktop/my-reviewer.capsule`。要在当前 Pi 项目使用队友发来的归档，输入 `/cap grab ~/Downloads/team-agent.capsule`。

### CLI 核心命令速查

在项目目录运行下面两行，先查看本项目及关联 Git worktree 的会话，再把最近完成的一条交给 DSH。

<!-- quickstart:begin -->
```sh
cap sessions
cap eject --to dsh
```
<!-- quickstart:end -->

| 想做什么 | 命令 |
| --- | --- |
| 换机器前保存一份私有工作快照 | `cap pack paper -o ../paper.capsule` |
| 把文件复制到接收方项目上一级目录，再挂载到当前项目 | `cap open ../paper.capsule --attach . --to pi` |
| 通过 SSH 传输名为 `paper` 的快照，只发送接收端缺少的对象 | `cap sync paper --to ssh://workstation/srv/capsules --ref paper` |
| 登录工作站后，在接收项目中打开刚传好的快照 | `cap open paper --store /srv/capsules --attach . --to pi` |
| 只分享第一轮教学对话，去掉工作区文件 | `cap distill paper --turns 1 --workspace-mode none --public -o ../lesson.capsule` |
| 发送前扫描生成的归档 | `cap audit-share ../lesson.capsule` |
| 检查本机集成状态和存储健康状况 | `cap doctor --json` |

SSH 两端都要安装 Capsule，示例中的 `workstation` 和 `/srv/capsules` 换成自己的 SSH 主机和可写的绝对存储路径。本机接力直接复用原项目目录。跨机打包则会带走选定的文件，默认跳过未跟踪的虚拟环境和构建缓存。[免账号离线示例](examples/quickstart/README.md) · [工作区策略](docs/WORKSPACE-POLICY.md)

## 风险提示与免责声明

- **独立项目。** Agent Capsule 是社区开源项目，与 OpenAI、DeepSeek、Anthropic 及 Pi 官方没有隶属或背书关系。宿主更新可能改变本地会话格式。
- **分享前检查内容。** 对话、工具输出和工作区快照可能含有私有源码、草稿、路径或凭据。完整快照留给自己；分享时用 `distill` 选出教学轮次和文件，再用 `audit-share` 扫描实际交付的归档，并人工读一遍要分享的正文。例如，若希望分享的经验都在第一轮，且无需附带工作区文件：

```sh
cap pack mentor
cap distill mentor --turns 1 --workspace-mode none --public -o ../lesson.capsule
cap audit-share ../lesson.capsule
```

- **保护接收方文件。** 挂载默认在文件冲突时中止。导入重要代码库或论文目录前，先查看 `git status`，提交或备份已有改动，包括尚未被 Git 跟踪的文件。软件按 MIT 许可证“原样”提供。[工作流分享与冲突处理](docs/WORKFLOW-SHARING.md)

## 从源码构建

从仓库页面取得源码，进入含 `package.json` 的仓库根目录。日常开发使用 Bun 1.4+。仓库已包含编译好的 CLI 和插件入口，无需准备宿主源码，就能进行类型检查、在操作系统沙箱中跑核心测试，并生成本地安装包：

```sh
bun install --frozen-lockfile
bun run check
bun run test:sandbox -- "$(command -v bun)" test "$PWD/test/core.test.ts"
npm pack --ignore-scripts
```

产物为 `agent-capsule-1.0.1.tgz`。维护者修改内置宿主集成后，需要把 `CAPSULE_PI_RUNTIME`、`CAPSULE_DSH_RUNTIME` 分别指向固定提交的干净 Pi、DSH 源码检出，再用 `bun run build` 重编 `lib/`。发行工作流列出了检出、沙箱构建和逐字节比对的步骤。[上游版本](src/projection-sources.ts) · [发行工作流](.github/workflows/release.yml)

在仓库根目录执行 `bun run dev:install`，即可让本机 CLI、DSH、Pi 和对话内 Skill 使用这份检出。首次从 npm 插件切换时，先退出 DSH Desktop。安装后重新打开 Desktop，在 Pi 中输入 `/reload` 即可载入新代码。[本地安装说明](INSTALL.md)

## 代码目录

| 目录 | 内容 |
| --- | --- |
| `.github/` | 持续集成、Pages 与发行工作流 |
| `benchmark/` | Context-Bench 题目、迁移场景与能力矩阵证据 |
| `docs/` | 协议、技术报告与 README 插画 |
| `examples/` | 离线快速体验和可复用的工作流示例 |
| `integrations/` | DSH 与 Pi 的原生聊天插件 |
| `lib/` | 随包发布的 CLI、工作进程、上下文投影与插件入口 |
| `scripts/` | 构建、沙箱、验证与发行工具 |
| `skills/` | Capsule 聊天 Skill 与会话内自捕获说明 |
| `src/` | 镜像存储、会话发现、宿主转换、分享与恢复引擎 |
| `test/` | 引擎、CLI、原生集成和文档回归测试 |

## 参与贡献

欢迎提交 Issue、适配新的 Harness、修复 Bug 或改进文档。报告问题时请注明操作系统、宿主版本及复现步骤。可以先运行 `cap doctor` 检查环境，分享诊断信息前请移除个人路径和私密对话。

提交 Pull Request 前，请运行类型检查及对应的沙箱回归。通过 Pull Request 提交工作流示例时，请使用合成或已获授权分享的对话，并先通过分享审计。

## 许可证与授权范围

核心代码、插件以及原创文档与插画采用 [MIT 许可证](LICENSE)，允许依照条款使用、修改与分发。随附的部分 Letta Context-Bench 题目与合成数据保留上游 Apache-2.0 授权。[评测集来源声明](benchmark/NOTICE.md) · [评测集许可证](benchmark/context-bench/LICENSE)

第三方产品名称归各自权利人所有，在本项目中用于标识兼容性。

## 致谢

感谢 DeepSeek Harness、Pi、Codex 和 Claude Code 团队构建这些 Agent 日常工作的环境，也感谢用自己的论文、代码库和工作流参与试用、反馈问题的同学与同事。
