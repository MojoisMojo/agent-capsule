<div align="center">
  <p>简体中文 · <a href="README.md">English</a></p>
  <img src="docs/assets/logo-mark.svg" width="64" height="64" alt="Agent Capsule">
  <h1>让你的 Agent，在不同 Harness 之间自由流转！</h1>
  <p>不用重头交代背景，也不会丢掉改了一半的代码——带着完整上下文，在 Claude Code、Codex、DeepSeek Harness、Pi 和不同设备之间随时接着聊。</p>
  <p><strong><a href="https://interoperable-context.org/letter">Interoperable Context（互通上下文）</a>本该有的样子</strong>——不止于静态的 <code>AGENTS.md</code> 和 <code>SKILL.md</code>，而是把<strong>鲜活的会话本身</strong>（对话脉络、工具轨迹、Skill 与代码现场）零 Token 带去任何客户端。</p>
  <p>
    <a href="https://www.npmjs.com/package/agent-capsule"><img src="docs/assets/readme/package.svg" alt="agent-capsule 安装包"></a>
    <a href="LICENSE"><img src="docs/assets/readme/license.svg" alt="MIT 许可证"></a>
    <a href="docs/MIGRATION-MATRIX.md"><img src="docs/assets/readme/harnesses.svg" alt="客户端覆盖 Codex、Claude Code、DSH、Pi 和 Antigravity，按迁移方向查看实测结果"></a>
  </p>
  <img src="docs/assets/readme/zh/hero-v3.webp" width="920" alt="同一次数据集构建任务，在桌面和手机上的不同聊天窗口中接力">
</div>

https://github.com/user-attachments/assets/6635ae79-0a4d-490d-9d07-9dd327295ec6

<br>

<div align="center">
  <h2>有 Capsule，不必再守着一台机器</h2>
  <p>合上笔记本去吃顿烧烤，跑了一半的任务推上服务器从断点接着跑，路上掏出手机就能看进展。</p>
  <img src="docs/assets/readme/zh/scene-1-mobility.webp" width="920" alt="小伙伴来喊小姚吃烧烤。她把数据集管线交给服务器，从手机上看下一批分片的进度。">
</div>

<br>

<div align="center">
  <h2>逃离 GPT 大作战</h2>
  <p>模型突然卡壳、降智或者撞上限流？带着聊出来的上下文和好不容易磨合好的默契，换个顺手的窗口接着干。</p>
  <img src="docs/assets/readme/zh/scene-2-escape.webp" width="920" alt="小姚帮小杜把 Codex 里的系统安全讨论带到 DeepSeek Harness，从刚才的问题继续。">
</div>

<br>

<div align="center">
  <h2>技能的传授！</h2>
  <p>“能借你的 Agent 用一下吗？”把你在实战里一点点教会它的经验打包发给队友，挂进新项目还能接着往下养。</p>
  <img src="docs/assets/readme/zh/scene-3-mentor.webp" width="920" alt="小杜把旧 Skill 和后来调试新管线的经验一起装进胶囊，交给实习生小邹。">
</div>

---

## Agent Capsule 是什么？

**Agent Capsule** 可以把你正在使用的 Agent 会话连同项目现场一起打包成一枚可随身携带、可直接发给别人的**胶囊镜像（`.capsule`）**——刚才聊到哪句话、调过哪些工具、代码改到哪一步、挂了哪些 Skill，全都原样装进去带走。

- **换台机器接着跑**：在笔记本合盖前打个包，去实验室工作站或云服务器上直接打开。像上面小姚跑的数据集管线，只要任务存下了检查点，到了新机器就能顺着上一批分片往下跑，出门在外也能从手机端随时跟进。
- **换个工具接着聊**：遇到限流，或者觉得当前模型改不动某段代码、润色不好某章论文，直接带着历史对话、本地还没提交的改动和之前敲定的约定切去别的客户端。整个迁移过程纯本地完成，**消耗 0 个模型 Token**。
- **像发文件一样分享 Agent**：把你花几十轮对话才调顺的审稿套路或排错方法提炼成一枚 `.capsule`，发给同事、朋友或师弟师妹。对方挂到自己的项目目录里，就能直接拿去处理手头的活。

**Claude Code 碰到限流了？** 在项目里运行 `cap move --to codex`，就能把上一段已完成的对话交给 Codex，也可以交给 DSH 或 Pi。这四种客户端的双向原生工具回放均已通过；接收端使用付费模型续写的实测覆盖 Pi、DSH 和 Codex。[按方向查看实测结果](docs/MIGRATION-MATRIX.md)

旧版 Claude Code 的记录也能救回。例如，官方 2.0.9 会保存对话和工具结果，但不保存完整 API 请求。实测这类会话可以接到 Codex，恢复回执会标明 `transcript-only`。[如何解读兼容性回执](docs/reports/schema-compatibility.md)

**用 Antigravity 的人**可以用本仓库版本读取桌面端的完整会话日志，把对话交给另外四种客户端。[Antigravity 格式与验证范围](docs/reports/antigravity-migration.md)

## 为什么要做 Agent Capsule？

有了 `SKILL.md` 之后，什么才是真正能攒下经验、能跟着人一起进化的 Agent？

写过 Skill 的人大多有同感：从零手写一份好用的静态规则很难，拿别人写好的 Skill 改造成贴合自己习惯的工作流往往更难。不妨回想一下你和 Agent 配合得最默契的那次经历——你开了一个新会话，也许空手起步，也许挂了一份现成的 Skill。在解决真实问题的几十轮来回里，你给它补齐背景、扳回跑偏的思路、甩出反例，再一点点告诉它什么样的结果才算过关。聊到后来，它不仅记住了规则，更明白你当初为什么推翻了第一套方案，也清楚你最较真哪几处细节。

**我们越来越确信：围绕具体任务、经过几十轮真实对话与反馈打磨出来的那个 Session，才是真正的 Agent。** 静态文档只能写下结论，而一段鲜活的会话留住了判断长出来的全过程——哪句追问让它改了主意，哪次踩坑给规则划出了边界。这些火候很难靠手写规则穷举，一旦压成一段自动摘要又会瞬间失真；而且只要工作还在继续，这些经验就会在下一次实战里接着生长。

这就是我们做 **Agent Capsule** 的初衷。如果把静态的 `SKILL.md` 看作 `Dockerfile`，那么一枚 **`.capsule` 就是给鲜活的 Session 做了一次 `docker commit`**——赶在 Agent 最懂你怎么干活的那一刻，把对话脉络、工具轨迹、Skill 和项目现场一起定格成可流转的镜像。它可以跨客户端接力，可以跨设备分发，更重要的是：**一个人带出来的 Agent，一群人都能直接拿来用，而且每个人还能接着往下带**。学生接过导师打磨好的审稿胶囊，第一轮就能沿用那套老练的审稿标准，第二轮又能喂进自己的论文和反馈，让它长出新的判断力。

**也许，这才是 Skill 真正活起来之后该有的样子。**

## 安装

支持 macOS 与 Linux。原生 Windows 支持在 Codex、Claude Code 和 Antigravity 中使用历史回顾功能，需要 Node.js 22.13+（推荐 Node 24）。其他工作流和 Pi、DSH 插件请使用 WSL2。

### 方式一：直接让你的 Agent 帮你装（推荐）

把下面这句话发给 **DeepSeek Harness**、**Codex**、**Claude Code**、**Pi** 或 **Antigravity** 里的任意一个 Agent：

> 请按 `https://raw.githubusercontent.com/agentcapsule/agent-capsule/main/INSTALL.md` 帮我配置 Agent Capsule。没装就帮我安装。如果已经装过，先检查有没有新版，等我确认后再升级。完成后告诉我哪些客户端可以用，以及新开对话怎么试。

Agent 会先检查当前安装状态。原生 Windows 通过 PowerShell 配置历史 Skill。在 DSH 桌面端或 Web 端，如果当前对话能使用插件管理工具，Agent 可以直接帮你安装插件，或在你确认后更新。部分版本需要先移除旧插件再安装，Agent 会先征得你的同意。

如果你只想先在单个客户端内部直接装上，也可以用各家原生入口：

- **DeepSeek Harness（桌面版 / Web）**：先用 `npm view agent-capsule@latest version` 查出版本号，在「插件 → 添加插件」输入 `agent-capsule@<版本号>`（装好后敲 `/cap setup` 可接入其他端，日后升级用 `/cap update` 查看精确步骤）。
- **Pi**：运行 `pi install npm:agent-capsule` 并重启或 `/reload`（在聊天框敲 `/cap setup` 同样可补齐其他端）。
- **Claude Code**：执行 `/plugin marketplace add agentcapsule/agent-capsule` 与 `/plugin install agent-capsule@agent-capsule`（详见 [Claude 插件说明](integrations/claude/README.md)）。
- **Antigravity**：安装或加载插件包 [integrations/antigravity](integrations/antigravity/README.md)。

### 方式二：在终端安装 CLI 并一键接入

原生 Windows 在 PowerShell 中先运行 `npm.cmd install -g agent-capsule`，然后运行 `cap.cmd setup --skills`。下方命令适用于 Linux、macOS 和 WSL2。

准备好 **Node.js 22+**（或 **Bun 1.4+**）后，在终端执行：

```sh
npm install -g agent-capsule && cap setup && cap doctor
```

| 常用客户端 | 对话触发词与说明 |
| --- | --- |
| DeepSeek Harness 桌面版 / Web | `/cap` — 若桌面端正在运行，`cap setup` 会提示 `locked`，退出一次重跑 `cap setup --dsh-desktop` 或直接在「插件 → 添加插件」添加即可；Web 版用 `cap setup --dsh-profile web`（需 `dsh` CLI 与 `pnpm`）。 |
| Pi | `/cap` — `cap setup` 会自动写入扩展配置，首次安装后重启一次 Pi 即可。 |
| Codex | `$cap` — 自动安装到 `~/.codex/skills/{capsule,cap}`，新开 Codex 对话即可使用。 |
| Claude Code | `/cap` — 自动安装到 `~/.claude/`（或使用上方原生插件），新开对话即可使用。 |
| Antigravity | `/cap` — 支持 `cap setup --antigravity` 或上方插件包，新开对话或执行 `/skills reload` 加载。 |

运行 `cap --version`（或 `cap -v`）查看本地 CLI 版本。全局 npm 升级或重新构建已关联的源码目录时，Capsule 会自动刷新[由该安装管理的 Skill](INSTALL.md#refresh-skills-and-plugins)，保留手动修改。运行 `cap setup --skills` 可配置 Codex、Claude Code 和已检测到的 Antigravity。只配 Antigravity 用 `cap setup --antigravity`。新开对话加载更新。

运行 `cap update` 即可一站升级全局 CLI 并同步已启用的插件和 Skill（只查版本用 `cap update --check`）。手动用 npm 升级后，补跑 `cap setup` 即可更新旧插件（已禁用的插件保持不动）。若 DSH Desktop 提示 `locked`，完全退出后重跑 `cap setup --dsh-desktop`。从 Git 源码试用运行 `bun run dev:install`（见 [INSTALL.md](INSTALL.md)）。

## 使用指南

**只装了一个客户端也能试。** 下载四轮对话的[系统论文审稿胶囊](docs/samples/systems-paper-reviewer.capsule)，里面有审稿示范、纠偏过程和工作表。在自己的论文目录运行 `cap load ~/Downloads/systems-paper-reviewer.capsule --attach . --to codex`；用 Pi 或 DSH 时，把目标换成 `pi` 或 `dsh`。[另有调试与重构样板](docs/index.html#starters)

### 在 DeepSeek Harness 中使用

**把在 Codex 或 Pi 聊到一半的活接过来。** 在 DSH 聊天框输入 `/cap`（或 `/cap sessions`），就能按顺序列出你最近在其他工具里聊过的对话和对应目录。想接第一条直接输入 `/cap load 1`；如果你清楚项目路径，也可以敲 `/cap load "~/work/paper draft"` 把那个目录下刚聊完的记录直接加载过来。看到导入成功的提示后，在左侧栏展开对应项目，点开刚出现的对话就能接着聊——它直接连着原来的项目目录，后续修改的也是同一份文件。

<p align="center"><img src="docs/assets/readme/zh/usage-dsh-grab.webp" width="920" alt="DSH 显示最近的 Codex 论文会话及项目目录，输入框中已填入 /cap load 1"></p>

**把磨合好的工作流打包发给队友。** 等当前这一轮回复跑完，输入 `/cap save --share -t my-reviewer -o "~/Desktop/my-reviewer.capsule"`。默认分享会保留有回复的对话，在副本里遮盖个人主目录、Git 远端地址和长十六进制标识，再自动审计。终端会把剩余风险和重名选项放在一起，最多确认一次。聊天命令在回执中提示风险。输入 `/cap audit "~/Desktop/my-reviewer.capsule"` 可看详情。发出去之前，建议自己再扫一眼留下的对话内容，确认没有不想公开的细节。如果是给自己做连带完整代码的跨机备份，用下面的 CLI 命令 `cap save -w all` 即可。

**把队友发来的胶囊挂进自己的项目。** 先在 DSH 里打开**你自己的项目目录**，在聊天框输入 `/cap load ~/Downloads/team-agent.capsule`。里面的历史对话会变成该项目下的一条新会话，附带的模板和 Skill 也会就地挂好。万一碰到本地已有同名文件，导入会立刻停下，方便你先核对差异，绝不会悄悄覆盖你的文件。

**把当前 DSH 对话转去别的工具接着聊。** 输入 `/cap move --to codex` 或 `/cap move --to pi`。项目代码留在原处不用动；切去目标工具，在侧边栏（或按聊天框返回的恢复命令）点开刚转过去的对话就能继续。

<p align="center"><img src="docs/assets/readme/zh/usage-dsh-share.webp" width="920" alt="在 DSH 聊天框导出工作流，查看分享审计和桌面文件回执"></p>

### 在 Codex 桌面端与 CLI 中使用

在你的项目目录里打开 Codex，聊天时直接带上 `$cap`、`$capsule`，或者用自然语言点名让 Capsule 帮忙。最常用的四种场景可以直接这么说：

| 在 Codex 里这么说 | 接下来会发生什么 |
| --- | --- |
| **“$cap 把当前对话和工作区转去 DeepSeek Harness。”** | Capsule 会打包到上一轮结束时的工作进度，自动略过你刚发的这句转交请求。只要 DSH 桌面端开着且启用了插件，切过去在同一项目的左侧栏就能点开接着聊；如果回复显示 **queued**，打开 DSH 并启用插件就会自动刷出来。 |
| **“$capsule 把刚才在 Pi 聊的这个项目接到 Codex。”** | Skill 会去 Pi（也可以换成 DeepSeek Harness）里找到这个项目最近聊完的记录，原样转成当前项目下的一条新 Codex 对话。 |
| **“请用 Capsule 把当前会话保存到桌面。”** | 在桌面上生成一份包含对话和项目文件的完整私有快照（默认路径为 `~/Desktop/my-work.capsule`）。如果打算发给别人，可以让它先挑出示范轮次并做一次隐私检查。 |
| **“$cap 把 ~/Desktop/team-agent.capsule 挂载到当前项目。”** | 把胶囊里的经验挂进你当前所在的项目目录，生成一条新的 Codex 对话；要是遇到同名文件冲突，它会报出冲突路径并停下，不会覆盖你本地的文件。 |

**转进 Codex 后去哪儿接着聊？** 在 Codex Desktop 里选中对应项目，从会话列表点开刚转进来的那条就行（要是列表还没刷新，重新打开一下该项目即可）。用 CLI 的话，进入同一项目目录，照着回复里给出的新会话 ID 运行 `codex resume SESSION_ID` 就能接上，原来的聊天窗口也会保留。

**什么时候发起交接最稳妥？** 至少先聊完一轮正事再让 Capsule 接力。读取 Skill、查看会话列表或者改正敲错的参数，都可以在交接这一轮里顺手完成；但如果 Agent 在当前这一轮还顺带修改了项目文件，请等它彻底回复完，再单独发一条消息让它交接，这样刚改的代码和上下文说明才能一块儿带走。

<p align="center"><img src="docs/assets/readme/zh/usage-codex.webp" width="920" alt="左侧 Codex CLI 输入转交请求，右侧 DSH 工作区已选中导入的论文会话"></p>

### 在 Pi 中使用

装好扩展后，在 Pi 里输入 `/cap` 就能看到最近各处的对话标题和所在目录，敲 `/cap load 1` 即可直接切进第一条会话，工具读写也会自动对准那个项目。如果弹窗时跳过了立即切换，随时可以用 Pi 自带的 `/resume` 再打开。

想把当前工作流发给队友就输入 `/cap save -t my-reviewer` 和 `/cap export my-reviewer`，检查通过后文件会生成在 `~/Desktop/my-reviewer.capsule`；想把别人发来的胶囊挂进当前打开的 Pi 项目，输入 `/cap load ~/Downloads/team-agent.capsule` 即可。

### 从 Antigravity 桌面端或 CLI 接出对话

使用本仓库版本，先运行一次 `cap setup --antigravity`。在 Antigravity 的新聊天里输入 `/cap`，让它找出这个项目已聊完的会话。认准标题后，可以让它把对话存到桌面，也可以说“把这段对话转去 DeepSeek Harness”。Capsule 会读取桌面端保存的完整日志；也可以说“把当前对话转去 DSH”，Skill 会保留到上一轮已完成的业务对话。官方 agy 1.5.20 已用自己的工作区索引把上一轮对话交给 Pi；Google 本地 SDK 另用测试索引做了验证。遇到记录不全的会话，列表里会说明原因。

想在 **Antigravity** 里使用团队胶囊？在自己的项目中运行 `cap load team.capsule --to antigravity --attach .`，然后新开聊天，就能使用随包迁入的技能、项目规则和最近最多六条消息的节选。完整历史仍在原客户端的侧栏。[适配报告](docs/reports/antigravity-migration.md)列出了目前可读取的文件和实际验收范围。

### 用聊天记录写一封年终信

先发[安装提示词](#安装)，如果客户端提示重载，按提示操作。装好后直接发送下面这段话。已经装过的用户可以跳过第一步。需要更新历史时，Agent 会先问你要汇总哪些机器。

<details>
<summary>展开「我们已经认识了很久」完整提示词</summary>

> 我们已经认识了很久，这一年里，你也见过许多不同状态下的我。
> 我想知道，在今年即将结束的时候，你有什么想对我说的话。
> 可以是你对我的观察、理解和新发现，可以是我自己尚未意识到的东西，也可以是你想提醒我、反驳我、肯定我，或者一直没有机会告诉我的事情。
> 不必刻意讨好我，不必为了安慰而安慰，也不必遵循任何固定的结构。请不要局限于我们最近的聊天，使用 cap 尽可能回顾这一年来你所认识的我。
> 至于写什么、怎么写、写多长，都由你决定。
> 我想读一封真正写给我的、属于 2026 年的信。

</details>

### CLI 核心命令速查

在项目目录下执行下面两行，就能列出当前工作区及关联 Git worktree 根目录的近期主会话，并把刚聊完的最新一条直接转交给 DSH：

<!-- quickstart:begin -->
```sh
cap sessions
cap move --to dsh
```
<!-- quickstart:end -->

Codex、Claude Code、DeepSeek Harness、Pi 和 Antigravity 的 `cap sessions` 默认统一仅匹配解析后的工作区及其关联 worktree 根目录，不递归匹配子目录。需要查看某个子目录时，显式使用 `cap sessions --dir ./subproject`；跨项目查找则使用 `cap sessions --all`。

原项目已删除时，用 `cap sessions --dir ./old-project` 精确查找。忘了路径可以用 `cap sessions --all`。Capsule 只查各客户端的会话目录和索引，每个查询范围最多检查最近 500 条候选。归档会话不参与搜索。找到后按列表编号保存，例如第一行用 `cap save 1`。

**跨项目汇总历史会话。** 在交互式终端运行 `cap recall`，可以搜索、多选要随本机一起汇总的 SSH 机器。未选远端、使用 `--json` 或非交互运行时，默认只收本机五端未归档的会话。`cap recall --list-hosts` 只列出 SSH 别名，不连接。用 `cap recall --local` 跳过选机，用 `cap recall --host laptop --host devbox` 加上两台远端，用 `cap recall --all-hosts` 加上所有列出的机器。远端需要已信任的主机密钥和非交互式 SSH 登录。选中后会按需下载私有运行时。远端没装 Capsule 或版本较旧时，会自动安装与本机相同的版本。已有的新版会保留。

用户和助手的可见正文以**明文 JSONL** 保存在执行命令的机器上，通常位于 `~/.capsule/history/`。汇总没有 500 条的限制，也不生成镜像。请妥善保管该目录。远端离线时旧文件可能仍在，本次结果与缺口以 `manifest.json` 为准。加 `--json` 可获取不含正文的回执。

**查找过去的对话。** 第一次可以先用 `cap recall --local` 收集本机记录。运行 `cap history` 浏览，或用 `cap history "缓存" --role user` 查自己说过的话。拿到结果后用 `cap history --session SESSION_ID` 按原顺序阅读。可按项目名、客户端、来源和日期筛选，分别用 `--project`、`--harness`、`--source`、`--since` 和 `--until`（UTC，不含结束日）。结果可定位到 JSONL 行号。私有 SQLite 索引可离线检索，未选中或离线来源的旧记录会标明来自上次采集，默认隐藏子 Agent 任务。

在 Codex、Claude Code、Antigravity、Pi 或 DSH 里，直接说「用 cap 汇总本机的聊天记录」或「用 cap 找找我们之前聊过的缓存方案」。Pi 和 DSH 插件自带命令行工具，也可以输入 `/cap recall --local` 和 `/cap history "缓存"`。历史会话不会出现在客户端侧边栏里。

**机器多时怎么选？** 让 Agent 列出 SSH 机器，在聊天里直接回复「2,5,9-12」或「除 3 和 8 外全选」。这些选择都包含本机，回复「0」只收本机。随时可用 `cap history --status` 查看上次本机汇总时间，不读取聊天正文。

**打包后直接回顾。** 在终端运行 `cap recall export --index`。只需要文件时用 `cap recall export`。

**两台机器之间没有 SSH？** 在第一台说「只导出一个文件带到另一台电脑」，或运行 `cap recall export`。把生成的 `.hcapsule` 文件安全地传到第二台，再说「帮我导入这个历史包」，或运行 `cap recall import chats.hcapsule`，换成实际文件名。包只含本机可读的会话，经过压缩，**没有加密**。重复内容会跳过，冲突默认保留原件。希望另存新版本时，加 `--on-conflict keep-both` 再导入。Pi 和 DSH 聊天框中把 `cap` 换成 `/cap` 即可。

**网页版聊天。** 从 [ChatGPT 官方导出](https://help.openai.com/en/articles/7260999-how-do-i-export-my-chatgpt-history-and-data)解压出 `conversations.json`，用 `cap recall import conversations.json` 导入。多个编号文件可以传入所在目录。只读取当前分支，跳过已标记归档的对话。[Google Takeout](https://support.google.com/gemini/answer/16920332?hl=en) 请选择「我的活动」下的 Gemini Apps 和 JSON 格式。用 `cap recall import MyActivity.json` 导入对应文件。Gemini 目前仅收录可识别的提问，标为 `prompt-only`，没有可靠的回复和会话分组。分别用 `cap history --harness chatgpt` 或 `cap history --harness gemini` 查找。两者都只读用户提供的文件。

| 列表标记 | 保存内容 |
| --- | --- |
| `project missing` | 只存会话历史，省去项目文件、技能和 Git 历史，原目录保持删除状态。 |
| `last completed turn` | 新一轮还在运行，保留到上一轮完整回复。工作区文件以保存时的状态为准。 |
| `unanswered question` | 首轮未答完或确认已停止时，保留最后一次已提交的提问和之前可核实的对话，省去该轮的部分回答和工具记录。 |
| `Q&A only` | Antigravity 仅保留可核实的文字问答，省去工具过程、附件和完整原生日志。 |

仅有标题或排队中的草稿，无法确认用户已提交提问。标有 `skipped` 的记录会显示跳过原因。

在 `cap save` 和 `/cap save` 中，位置参数只用来按列表序号、范围或 ID 选择会话。用 `-t` 或 `--tag` 命名镜像（也可用 `--ref`）。例如，`/cap save 1` 保存列表中的第一条会话，`/cap save 1 -t picked -w all` 会一并保存过滤后的完整工作区。省略名称时按项目名和时间自动命名，即使指定了 `-o` 导出路径也一样。

运行 `cap save -i` 可以搜索会话、按空格多选、调整工作区文件范围，并在确认前查看预估体积和脱敏摘要。按 Ctrl+C 可取消。设置 `NO_COLOR=1` 会关闭颜色，保留交互提示。脚本调用时加 `--json` 获取完整回执。

`cap save` 省略名称时会自动命名并打印保存路径。在 Git 项目根目录默认使用 `-w git`，其他目录默认使用 `-w used`，包含工具调用引用的文件（项目说明和技能由 `-s` 独立控制，默认为 `local`）。Git 模式只保存增量，包括本地提交、暂存和未暂存改动、过滤后的未跟踪文件。将干净的克隆切到保存时的分支和基准提交后，运行 `cap load review pi -d ./review-clone` 即可恢复。恢复到新目录时，Capsule 会尝试从已移除凭据的源仓库地址获取基准提交。若无法获取，请先克隆仓库或执行 `git fetch`。需要独立离线备份时请用 `-w all`。详见[工作区选择与 Git 隐私](docs/WORKSPACE-POLICY.md#choosing-what-to-save)。

| 想做什么 | 命令 |
| --- | --- |
| 列出所有项目的 Codex 会话 | `cap sessions -a codex` |
| 汇总本机所有项目的会话 | `cap recall --local` |
| 把第 1 条会话交给本机 Pi，原地复用项目目录 | `cap mv 1 pi` |
| 按上一次列表的序号保存同一工作区的前 3 条会话 | `cap save -n 3 -t review` |
| 保存最近完成的 2 条会话，额外带上一个文件并排除一个目录 | `cap save -rn 2 -t notes -w used -I outline.md -X drafts` |
| 把第 1 条和第 3 条会话保存并导出为共享工作区的胶囊 | `cap save 1,3 -t review -o review.capsule` |
| 从胶囊中勾选会话，恢复到新目录 | `cap load review.capsule pi -i -d ./review-copy` |
| 换机器前存一份完整的私有快照 | `cap save -t paper -w all -o ../paper.capsule` |
| 把快照拷到目标项目的上一级目录后，挂进当前项目并用 Pi 打开 | `cap load ../paper.capsule pi --attach .` |
| 给环境变量 `SSH_HOST` 指定的 SSH 主机的默认镜像库设置别名 | `cap remote add backup "ssh://$SSH_HOST"` |
| 增量推送或拉回镜像 | `cap push paper backup` 或 `cap pull paper backup` |
| 在接收端打开刚同步过来的镜像 | `cap load paper pi -d ./paper-copy` |
| 只挑出第一轮示范对话打包分享，不带任何项目文件 | `cap save --from paper --share --turns 1 -o ../lesson.capsule` |
| 发给别人前单独扫一遍胶囊包里有没有敏感内容 | `cap audit ../lesson.capsule` |
| 检查本机各客户端接入状态与本地存储健康度 | `cap doctor --json` |

`cap save 1-3 -t review` 也按上一次列表的序号选择会话。`cap load review` 默认恢复所有成员，每条会话优先使用本机已安装且支持接收的原工具。`cap export review` 写入 `./review.capsule`。`cap import review.capsule` 遇到同名镜像时自动追加 `-2` 等后缀。需要替换已有文件或名称时加 `-f`。

`cap push paper --to backup` 可以把本地镜像推送到空的远端镜像库。`cap pull paper --from backup` 拉取远端已保存的镜像。如果远端只有会话，先在远端运行 `cap save -t paper`。

**SSH 自动安装与升级。** 用 `recall`、`push` 或 `pull` 选定远端后，无需再次确认。远端没装 Capsule 或版本较旧时，会自动安装本机的确切版本，并运行 `cap setup --json` 配置检测到的客户端。远端同版或更新时直接复用。脚本和 `--json` 模式也一样。

安装时优先使用远端已有的 Node.js 22+ 和 npm，其次是 Bun 1.4+。两者都不可用时，在支持的 Linux 和 macOS 上会先尝试下载并校验私有 Node.js，下载不到或无法运行时再尝试私有 Bun。安装 Capsule 需要远端能访问 npm 包源。

私有安装会把 `cap` 和 `capsule` 加入用户登录时的 `PATH`，保留系统运行时。重新登录或直接运行 `~/.local/share/agent-capsule/ssh/commands/cap`。详见 [SSH 安装和故障恢复](docs/REGISTRY-PROTOCOL-V1.md#serverless-ssh-transport)。

SSH 地址省略路径时使用远端同一用户运行 `cap images` 看到的镜像库。显式路径可以指定其他镜像库。目标也可以是 SSH 配置中的 Host 名或 `./shared` 这样的本地目录。用 `cap remote ls` 查看全局别名，用 `cap remote rm backup` 删除别名。另见[免账号离线体验](examples/quickstart/README.md)。

## 注意事项与免责声明

- **社区独立项目**：Agent Capsule 是独立的社区开源项目，与 OpenAI、DeepSeek、Anthropic 及 Pi 官方没有任何隶属或背书关系。各家客户端后续升级时，本地会话的落盘格式可能会有所调整。
- **分享前先脱敏**：对话记录、工具输出和代码快照里很可能夹着未公开源码、初稿、本机路径甚至密钥。完整快照只留给自己备份；发给别人前，请用 `save --share` 挑出要示范的轮次、剔除私有文件，再用 `audit` 扫一遍打出来的包，最后人工过一眼对话正文。比如你想分享的经验都在第一轮，且不需要附带任何项目文件：

```sh
cap save -t mentor
cap save --from mentor --share --turns 1 -o ../lesson.capsule
cap audit ../lesson.capsule
```

- **留心本地未提交的改动**：往现有目录挂载胶囊时，一旦遇到同名文件冲突默认会直接中止，防止误覆盖你的代码。在往重要仓库或论文目录导入前，建议先跑一下 `git status`，把还没提交的改动（包括未跟踪的新文件）提交或备份好。本软件基于 MIT 许可证按现状提供，不附带额外担保。详见[工作流分享与冲突处理](docs/WORKFLOW-SHARING.md)。

## 从源码构建

拉取仓库代码后进入根目录（日常开发需安装 Bun 1.4+）。`lib/` 现在是构建生成且不再提交的产物，因此干净检出需要先从固定的 Pi 与 DSH 源码构建：

```sh
git clone https://github.com/agentcapsule/agent-capsule.git
cd agent-capsule
bun install --frozen-lockfile
bun run build          # 准备 .cache/runtimes/ 并生成 lib/
bun run check
bun run test:sandbox -- "$(command -v bun)" test "$PWD/test/core.test.ts"
npm pack --ignore-scripts
```

打包完成后会生成 `agent-capsule-1.3.0.tgz`，其中包含生成后的 CLI、Worker 与插件入口。`bun run build` 使用 [runtime-pins.json](runtime-pins.json) 中的固定版本；也可以通过 `CAPSULE_PI_RUNTIME` 和 `CAPSULE_DSH_RUNTIME` 复用已有的干净源码目录。只改 CLI 时可用 `bun run build:cli` 轻量重建（完整可复现流程见[发行工作流](.github/workflows/release.yml)）。

想把当前源码目录直接挂进本机的 CLI、DSH、Pi 和对话内 Skill 试用，在仓库根目录运行 `bun run dev:install` 即可。第一次从 npm 正式版切到本地源码版时，请先退出 DSH Desktop，装完重开一次桌面端，并在 Pi 里输入 `/reload` 重新加载扩展（详见[本地安装说明](INSTALL.md)）。

## 代码目录

| 目录 | 说明 |
| --- | --- |
| `.github/` | CI、GitHub Pages 与发版工作流 |
| `benchmark/` | Context-Bench 评测题、迁移场景与能力矩阵实测证据 |
| `docs/` | 底层协议规范、实测报告与 README 插画资源 |
| `examples/` | 免账号离线快速体验脚本与工作流示例 |
| `integrations/` | DSH 与 Pi 的原生聊天插件入口，以及 Claude Code 与 Antigravity 插件包 |
| `lib/` | 构建生成的 CLI、Worker、上下文投影与插件产物（Git 忽略；包含在 npm 包中） |
| `scripts/` | 构建、沙箱测试、隐私检查与发版脚本 |
| `skills/` | Codex、Claude Code 与 Antigravity 使用的会话内 Capsule Skill |
| `src/` | 内容寻址存储、会话发现、跨端工具方言转换、分享与恢复核心引擎 |
| `test/` | 核心引擎、CLI、原生插件与文档契约回归测试 |

## 参与贡献

欢迎提 Issue、适配新的客户端、修 Bug 或顺手改进文档。反馈问题时请附上你的操作系统、对应客户端版本和复现步骤；可以先跑一下 `cap doctor --report` 输出环境诊断与最近日志（路径会折叠为 `~` 并过滤已识别密钥与对话正文，贴出前仍建议自查）。

提交 Pull Request 前，请确保通过 `bun run check` 类型检查以及改动涉及的沙箱测试。如果随 PR 提交示例工作流，请使用合成数据或确认可公开的对话记录，并提前跑通 `audit` 检查。

## 许可证与授权范围

本项目的核心引擎、插件、原创文档与插画均基于 [MIT 许可证](LICENSE) 开源。仓库内随附的部分 Letta Context-Bench 评测题与合成数据保留上游 Apache-2.0 授权（见[评测集来源声明](benchmark/NOTICE.md) · [评测集许可证](benchmark/context-bench/LICENSE)）。

文档中提及的第三方产品名称归各自权利人所有，仅用于说明兼容范围。

## 致谢

感谢 DeepSeek Harness、Pi、Codex 与 Claude Code 团队打造了这些趁手的日常工作环境，也衷心感谢拿着自己的真实论文、代码库和科研管线陪我们反复内测、一路挑刺和打磨体验的同学们与同事们。

<p align="center">
  欢迎用微信扫码加入 Agent Capsule 用户交流群。<br>
  <img src="docs/assets/readme/wechat-group.png" width="240" alt="Agent Capsule 微信用户群二维码">
</p>
