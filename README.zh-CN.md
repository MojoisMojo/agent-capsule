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

## 安装与快速上手

### 一句话让你的 Agent 自动安装（推荐）

把下面这句话直接发给你正在使用的 **Codex**、**DeepSeek Harness**、**Pi** 或 **Claude Code**：

> 请帮我运行 `npm install -g agent-capsule` 全局安装 Capsule，接着执行 `cap setup --json` 和 `cap doctor --json` 自动配置本机已安装的 Harness（Codex、DeepSeek Harness 桌面版、Pi、Claude Code），确认 `store.valid` 通过后，告诉我是否需要重启已打开的桌面端或 Pi 窗口。

完整的非交互回退规范（Node.js 22+ / Bun 1.4+ 环境检测、`EACCES` 用户目录前缀安装及 `npmmirror` 镜像回退）见 [INSTALL.md](INSTALL.md)。

### 先在聊天框里试一次

也可以直接在宿主界面中启用插件：

1. **装到接收端。** 在 DSH Desktop 左侧打开「插件 → 添加插件」，输入 `agent-capsule` 并在 **desktop** 配置中启用。使用 Pi 时，运行 `pi install npm:agent-capsule` 后重启 Pi。
2. **接过一段对话。** 在接收端聊天框输入 `/cap`，查看本机最近已完成的会话。再输入 `/cap grab 1` 接过第一条。DSH 会把它放进项目侧栏，Pi 会切换到导入的会话。
3. **从 Codex 发起接力。** 输入一次 `/cap setup` 安装配套 Skill。之后直接在 Codex 里说 **“$cap 把当前对话和工作区转去 DeepSeek Harness”**。要从 DSH 或 Pi 分享工作流，输入 `/cap export my-agent`，审计通过后可在桌面找到 `my-agent.capsule`。

### 在终端使用

具备 Node.js 22+（或 Bun 1.4+）与 `npm` 时，可直接全局安装 `cap` / `capsule` 并一键注册本机宿主：

```sh
npm install -g agent-capsule
cap setup
cap doctor
```

`cap setup` 会配置聊天 Skill，并为检测到的 DSH 桌面端和 Pi 注册插件，即使终端 `PATH` 里没有 `dsh` 或 `pi` 命令也能完成配置。如果桌面配置处于锁定状态，请先退出 DSH Desktop 再运行 `cap setup --dsh-desktop`。可用 `--skills`、`--dsh-desktop` 或 `--pi` 单独选择集成（脚本调用可加 `--json`）。使用 `cap rebuild --sandbox` 时，需在 Capsule 旁安装 `@anthropic-ai/sandbox-runtime`。

在正在工作的项目目录，先查看本项目及关联 Git worktree 的会话，再把最近完成的会话交给 DSH。打开 DSH Desktop 的同一项目，就能在侧栏找到它。

<!-- quickstart:begin -->
```sh
cap sessions
cap eject --to dsh
```
<!-- quickstart:end -->

本机接力会直接在原目录续聊，工作区文件无需复制。打包带走时，Capsule 默认跳过未跟踪的虚拟环境和构建缓存，可用 `cap pack --include-ephemeral` 纳入。指向项目外的软链接会列在打包摘要中。需要遇到这类链接就中止时，使用 `cap pack --strict-symlinks`。

要给自己留一份完整快照，可以运行 `cap pack -o ../reviewer.capsule`。复制到另一台机器后，把文件放在接收项目的上一级目录，在项目里运行 `cap open ../reviewer.capsule --attach . --to pi`。也可以用合成项目完整体验打包、派生和挂载流程。[免模型账号的离线示例](examples/quickstart/README.md)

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
| `docs/` | 协议、技术报告、Capsule Hub 与正式插画 |
| `examples/` | 离线快速体验和可复用的工作流示例 |
| `integrations/` | DSH 与 Pi 的原生聊天插件 |
| `lib/` | 随包发布的 CLI、工作进程、上下文投影与插件入口 |
| `scripts/` | 构建、沙箱、验证与发行工具 |
| `skills/` | Capsule 聊天 Skill 与会话内自捕获说明 |
| `src/` | 镜像存储、会话发现、宿主转换、分享与恢复引擎 |
| `test/` | 引擎、CLI、原生集成和文档回归测试 |

## 参与贡献

欢迎提交 Issue、适配新的 Harness、修复 Bug 或改进文档。报告问题时请注明操作系统、宿主版本及复现步骤。可以先运行 `cap doctor` 检查环境，分享诊断信息前请移除个人路径和私密对话。

提交 Pull Request 前，请运行类型检查及对应的沙箱回归。若你培养出一套论文审稿、测试驱动调试等可复用的工作流，也欢迎将经过审计的示例提交给 Capsule Hub。[工作流示例](examples/starter-agents) · [Capsule Hub](docs/product/index.html)

## 许可证与授权范围

核心代码、插件以及原创文档与插画采用 [MIT 许可证](LICENSE)，允许依照条款使用、修改与分发。随附的部分 Letta Context-Bench 题目与合成数据保留上游 Apache-2.0 授权。[评测集来源声明](benchmark/NOTICE.md) · [评测集许可证](benchmark/context-bench/LICENSE)

第三方产品名称归各自权利人所有，在本项目中用于标识兼容性。

## 致谢

感谢 DeepSeek Harness、Pi、Codex 和 Claude Code 团队构建这些 Agent 日常工作的环境，也感谢用自己的论文、代码库和工作流参与试用、反馈问题的同学与同事。
