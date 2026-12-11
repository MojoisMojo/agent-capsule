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
  <p><a href="docs/assets/demos/claude-to-codex-cli.mp4">看 Claude Code 把改了一半的代码交给 Codex（20 秒）</a><br>原速节选两端 CLI 的真实输出，模型响应由本地服务按固定脚本返回。</p>
</div>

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

**Claude Code 碰到限流了？** 在项目里运行 `cap eject --to codex`，就能把上一段已完成的对话交给 Codex，也可以交给 DSH 或 Pi。这四种客户端的双向原生工具回放均已通过；接收端使用付费模型续写的实测覆盖 Pi、DSH 和 Codex。[按方向查看实测结果](docs/MIGRATION-MATRIX.md)

旧版 Claude Code 的记录也能救回。例如，官方 2.0.9 会保存对话和工具结果，但不保存完整 API 请求。实测这类会话可以接到 Codex，恢复回执会标明 `transcript-only`。[如何解读兼容性回执](docs/reports/schema-compatibility.md)

**用 Antigravity 的人**可以用本仓库版本读取桌面端的完整会话日志，把对话交给另外四种客户端。[Antigravity 格式与验证范围](docs/reports/antigravity-migration.md)

## 为什么要做 Agent Capsule？

有了 `SKILL.md` 之后，什么才是真正能攒下经验、能跟着人一起进化的 Agent？

写过 Skill 的人大多有同感：从零手写一份好用的静态规则很难，拿别人写好的 Skill 改造成贴合自己习惯的工作流往往更难。不妨回想一下你和 Agent 配合得最默契的那次经历——你开了一个新会话，也许空手起步，也许挂了一份现成的 Skill。在解决真实问题的几十轮来回里，你给它补齐背景、扳回跑偏的思路、甩出反例，再一点点告诉它什么样的结果才算过关。聊到后来，它不仅记住了规则，更明白你当初为什么推翻了第一套方案，也清楚你最较真哪几处细节。

**我们越来越确信：围绕具体任务、经过几十轮真实对话与反馈打磨出来的那个 Session，才是真正的 Agent。** 静态文档只能写下结论，而一段鲜活的会话留住了判断长出来的全过程——哪句追问让它改了主意，哪次踩坑给规则划出了边界。这些火候很难靠手写规则穷举，一旦压成一段自动摘要又会瞬间失真；而且只要工作还在继续，这些经验就会在下一次实战里接着生长。

这就是我们做 **Agent Capsule** 的初衷。如果把静态的 `SKILL.md` 看作 `Dockerfile`，那么一枚 **`.capsule` 就是给鲜活的 Session 做了一次 `docker commit`**——赶在 Agent 最懂你怎么干活的那一刻，把对话脉络、工具轨迹、Skill 和项目现场一起定格成可流转的镜像。它可以跨客户端接力，可以跨设备分发，更重要的是：**一个人带出来的 Agent，一群人都能直接拿来用，而且每个人还能接着往下带**。学生接过导师打磨好的审稿胶囊，第一轮就能沿用那套老练的审稿标准，第二轮又能喂进自己的论文和反馈，让它长出新的判断力。

**也许，这才是 Skill 真正活起来之后该有的样子。**

## 安装

支持 macOS 与 Linux。Windows 用户请在同一个 WSL2 发行版中安装 Capsule 和命令行客户端；Windows 桌面应用里的会话需要单独交接。WSL2 尚无专项实测记录。

### 一句话让你的 Agent 自动装好（推荐）

把下面这段话直接复制给你正在用的 **Codex**、**DeepSeek Harness**、**Pi** 或 **Claude Code**，让它自己装好并配通本机环境：

> 请帮我运行 `npm install -g agent-capsule` 全局安装 Capsule，接着执行 `cap setup --json` 和 `cap doctor --json` 自动接入本机已安装的客户端（Codex、DeepSeek Harness 桌面版、Pi、Claude Code），确认 `store.valid` 通过后，告诉我是否需要重启一下已打开的桌面端或 Pi 窗口。

遇到全局目录没写权限（`EACCES`）、找不到高版本 Node，或国内网络连不上官方 npm 源时，Agent 可直接按 [INSTALL.md](INSTALL.md) 里的免交互兜底方案自动处理。如果你直接 clone 了本仓库源码想尝鲜最新提交，也可以在仓库根目录执行 `bun run dev:install` 把本地代码挂进各个客户端（详见[本机安装说明](INSTALL.md)）。

### 只在单个工具里手动开启

| 常用工具 | 开启方式 |
| --- | --- |
| DeepSeek Harness 桌面版 | 在左侧栏打开「插件 → 添加插件」，输入 `agent-capsule`，在 **desktop** 配置里启用即可。 |
| Pi | 运行 `pi install npm:agent-capsule`，装完重启一次 Pi。 |
| Codex | 在 DSH 或 Pi 里输入 `/cap setup`，或者装好 CLI 后运行 `cap setup --skills`，新开一个 Codex 对话就能直接调用 Skill。 |
| Claude Code | 运行 `cap setup --skills`，新开聊天后输入 `/cap`。 |
| Antigravity | 在源码版本中运行 `cap setup --antigravity`，新开聊天后即可使用 Skill。 |
| 终端（CLI） | 准备好 Node.js 22+ 和 npm，运行 `npm install -g agent-capsule`，再跑一遍 `cap setup` 和 `cap doctor`。 |

哪怕终端 `PATH` 里没配 `dsh` 或 `pi` 命令，`cap setup` 也会自动扫描本机的客户端配置完成接入。如果提示 DSH 桌面端配置正被占用，先退出 DSH，执行 `cap setup --dsh-desktop`，再重新打开就行。

**使用 DSH CLI 或 Web 界面？** 安装好 DSH 和 pnpm 后，运行 `cap setup --dsh-profile web`，再启动 `dsh --profile web`。胶囊会通过该 profile 的原生接口登记工程和会话。只安装 CLI 时，setup 默认选择 Web；`--dsh-desktop` 明确选择桌面应用。更新插件后，需要重启已经运行的 profile。

## 使用指南

### 从终端开始

运行 `cap`，可以直接选择会话，也可以分别用 **Client（客户端）**、**Project（工程）**、**Title（标题）** 缩小范围。在会话列表输入文字会搜索标题和首句，已选的客户端和工程条件会保留，直到主动清除。每项结果显示客户端、工程名和可取得的原生标题，全程不用查找或手敲会话 ID。

客户端筛选支持 `dsh` 等短名。客户端或工程搜索没有匹配项时，会留在输入框等待修改；可用方向键明确选择 All 或 Back。

选中会话后，选择目标客户端并确认接收工程；默认选中来源会话的原工程，确认时按 `p` 可改选其他已发现工程。选 **Back to conversations（返回会话）** 可回到来源列表，保留筛选和选中项。完成页可直接打开支持的客户端，或复制完整续聊命令；退出完成页、打开或复制失败时，已导入的会话和打印的继续命令仍然保留。DSH 如果正在等待插件接收，会显示该打开的工程和会话标题。

经过压缩的会话，在目标客户端中显示的消息可能更少。确认前的预览分别列出有效消息数与保留的原生归档记录数；目标模型从有效上下文继续工作。

当前仓库版本还提供 **Move several matching conversations…（迁移多条匹配会话）**。可以逐条多选，也可以选择同一工程、同一来源客户端最近 5 条、最近 10 条或全部会话。本机批量迁移把历史和技能接到来源工程或另一个已有工程，业务文件留在当前工程。每条都有独立结果，完成页给出可续跑或重试失败项的 manifest 路径。

单条会话还可以选 **Continue on another machine over SSH（通过 SSH 在另一台机器继续）**，选择接收客户端、工程及文件范围，并记住上次成功的目标；完成后可直接通过 SSH 打开，或复制可用的完整命令。退出完成页会保留已迁入的会话。两台机器都需要安装 Capsule，不用输入会话 ID。

| 想做什么 | 命令 |
| --- | --- |
| 选择会话，切换客户端 | `cap` |
| 接入已安装的客户端 | `cap setup` |
| 选择会话，保存为私人 `.capsule` 备份 | `cap save` |
| 为文件或 HTTP(S) 直链选择目标客户端 | `cap load session.capsule` |

菜单需要交互式终端。脚本中可明确指定目标，例如 `cap load session.capsule --attach . --to pi --json`。状态和恢复检查点默认存放在 `~/.agentcapsule/`，也可通过 `CAPSULE_HOME` 或显式 `--store` 指定目录。`cap --help` 是简短指引，`cap --help --all` 列出高级命令。

胶囊与接收工程中的文件冲突时，菜单可选择保留工程文件、只导入历史和缺失技能，也可改选工程或取消。重试始终使用首次导入的同一镜像；确认期间被替换的接收目录需要重新选择。

**只装了一个客户端也能试。** 下载四轮对话的[系统论文审稿胶囊](docs/samples/systems-paper-reviewer.capsule)，里面有审稿示范、纠偏过程和工作表。在自己的论文目录运行 `cap load`，选择下载好的文件，再选择 Codex、Pi 或 DSH。也可以在 `cap load` 后直接给文件路径或 HTTP(S) `.capsule` 直链。[另有调试与重构样板](docs/index.html#starters)

### 在 DeepSeek Harness 中使用

**把在 Codex 或 Pi 聊到一半的活接过来。** 在 DSH 聊天框输入 `/cap`（或 `/cap recent`），就能按顺序列出你最近在其他工具里聊过的对话和对应目录。想接第一条直接输入 `/cap grab 1`；如果你清楚项目路径，也可以敲 `/cap grab "~/work/paper draft"` 把那个目录下刚聊完的记录直接捞过来。看到导入成功的提示后，在左侧栏展开对应项目，点开刚出现的对话就能接着聊——它直接连着原来的项目目录，后续修改的也是同一份文件。

<p align="center"><img src="docs/assets/readme/zh/usage-dsh-grab.webp" width="920" alt="DSH 显示最近的 Codex 论文会话及项目目录，输入框中已填入 /cap grab 1"></p>

**把磨合好的工作流打包发给队友。** 等当前这一轮回复跑完，输入 `/cap export my-reviewer`。它会自动剔除项目里的无关杂物、只带上必要的项目指令和 Skill，顺手检查一遍有没有漏掉密钥等敏感信息，没问题就会在桌面上生成 `~/Desktop/my-reviewer.capsule`。发出去之前，建议自己再扫一眼留下的对话内容，确认没有不想公开的细节。如果是给自己做连带完整代码的跨机备份，用下面的 CLI `pack` 命令即可。

**把队友发来的胶囊挂进自己的项目。** 先在 DSH 里打开**你自己的项目目录**，在聊天框输入 `/cap grab ~/Downloads/team-agent.capsule`。里面的历史对话会变成该项目下的一条新会话，附带的模板和 Skill 也会就地挂好。万一碰到本地已有同名文件，导入会立刻停下，方便你先核对差异，绝不会悄悄覆盖你的文件。

**把当前 DSH 对话转去别的工具接着聊。** 输入 `/cap eject --to codex` 或 `/cap eject --to pi`。项目代码留在原处不用动；切去目标工具，在侧边栏（或按聊天框返回的恢复命令）点开刚转过去的对话就能继续。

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

装好扩展后，在 Pi 里输入 `/cap` 就能看到最近各处的对话标题和所在目录，敲 `/cap grab 1` 即可直接切进第一条会话，工具读写也会自动对准那个项目。如果弹窗时跳过了立即切换，随时可以用 Pi 自带的 `/resume` 再打开。

想把当前工作流发给队友就输入 `/cap export my-reviewer`，检查通过后文件会生成在 `~/Desktop/my-reviewer.capsule`；想把别人发来的胶囊挂进当前打开的 Pi 项目，输入 `/cap grab ~/Downloads/team-agent.capsule` 即可。

### 从 Antigravity 桌面端或 CLI 接出对话

使用本仓库版本，先运行一次 `cap setup --antigravity`。在 Antigravity 的新聊天里输入 `/cap`，让它找出这个项目已聊完的会话。认准标题后，可以让它把对话存到桌面，也可以说“把这段对话转去 DeepSeek Harness”。Capsule 会读取桌面端保存的完整日志；也可以说“把当前对话转去 DSH”，Skill 会保留到上一轮已完成的业务对话。官方 agy 1.5.20 已用自己的工作区索引把上一轮对话交给 Pi；Google 本地 SDK 另用测试索引做了验证。遇到记录不全的会话，列表里会说明原因。

想在 **Antigravity** 里使用团队胶囊？在自己的项目中运行 `cap open team.capsule --to antigravity --attach .`，然后新开聊天，就能使用随包迁入的技能、项目规则和最近最多六条消息的节选。完整历史仍在原客户端的侧栏。[适配报告](docs/reports/antigravity-migration.md)列出了目前可读取的文件和实际验收范围。

### CLI 核心命令速查

交互操作直接用上面的 `cap`。如果需要脚本化交给 DSH，在项目目录下执行下面两行，列出当前项目（及关联 Git worktree）的会话，并转交刚聊完的最新一条：

<!-- quickstart:begin -->
```sh
cap sessions
cap eject --to dsh
```
<!-- quickstart:end -->

| 想做什么 | 命令 |
| --- | --- |
| 换机器前存一份完整的私有快照 | `cap save paper -o ../paper.capsule` |
| 把快照拷到目标项目的上一级目录后，挂进当前项目并用 Pi 打开 | `cap load ../paper.capsule --attach . --to pi` |
| 把当前工程的全部 Codex 会话迁到 Pi（仓库版本） | `cap migrate --harness codex --to pi --all` |
| 预览最近五条 Codex 会话迁到 Claude 的结果（仓库版本） | `cap migrate --harness codex --to claude --last 5 --dry-run --json` |
| 通过 SSH 增量同步 `paper` 快照（只传远端缺少的数据块） | `cap sync paper --to ssh://workstation/srv/capsules --ref paper` |
| 选择会话，直接迁入另一台机器的 Pi（仓库版本） | `cap migrate --pick --ref handoff --to ssh://workstation/srv/capsules --target pi --into /srv/project` |
| 登录工作站后，在目标项目目录里打开刚同步过来的快照 | `cap open paper --store /srv/capsules --attach . --to pi` |
| 只挑出第一轮示范对话打包分享，不带任何项目文件 | `cap distill paper --turns 1 --workspace-mode none --public -o ../lesson.capsule` |
| 发给别人前单独扫一遍胶囊包里有没有敏感内容 | `cap audit-share ../lesson.capsule` |
| 检查本机各客户端接入状态与本地存储健康度 | `cap doctor --json` |

走 SSH 同步时，两边机器都要装好 Capsule，把示例里的 `workstation` 和 `/srv/capsules` 换成你自己的 SSH 主机和可写绝对路径即可。本机不同工具间互转会原地复用项目目录；打包带去别的机器时，默认会自动跳过 `node_modules`、`.venv`、构建缓存等未纳入 Git 跟踪的临时目录。详见[免账号离线体验](examples/quickstart/README.md) · [工作区文件策略](docs/WORKSPACE-POLICY.md)。

SSH `migrate` 会发布到接收机器自身的客户端 profile。已有工程保留业务文件；新工程恢复所选工作区。结果会说明原生登记状态，并打印下一步。Pi 的继续命令沿用接收 profile，重试也保持一致。`--isolated-state` 只恢复到独立目录，不登记到客户端；独立 Pi 恢复沿用打开它的终端配置。`--from SSH_URI` 接收已经保存的快照；远端继续对话后，先重新保存，再把新增历史迁回。

SSH 继续命令使用接收端的绝对启动器，并为 Pi／Claude 补上必要的 Node 目录。重试时若接收工程被移动或删除，会停下要求核对，保留已有原生会话。本机单条迁移每次创建独立会话；SSH 重试与批量续跑复用已经发布的目标。

本机单条迁移也支持 `--into PROJECT`：已有工程接收历史和缺失技能，保留自己的文件和规则；新目录恢复所选工作区。为另一工程捕获技能时会遵守来源的 Git 排除规则。`migrate` 或 `eject` 的本地 Store 目标请写成 `./store` 等明确路径；无法识别的裸客户端名称会在写入前报错。`sync` 继续支持裸 Store 名称。

批量迁移目前在本机执行。`--workspace PROJECT` 选择来源工程，`--into EXISTING_PROJECT` 把历史和技能接到另一已有工程。使用结果中打印的 manifest 路径运行 `cap migrate --resume BATCH_MANIFEST`，加 `--retry-failed` 可只重试失败项。queued 或 pending 注册状态会单独汇总；发布中断而无法确认结果时，需要先核对再重新发布。

## 注意事项与免责声明

- **社区独立项目**：Agent Capsule 是独立的社区开源项目，与 OpenAI、DeepSeek、Anthropic 及 Pi 官方没有任何隶属或背书关系。各家客户端后续升级时，本地会话的落盘格式可能会有所调整。
- **分享前先脱敏**：对话记录、工具输出和代码快照里很可能夹着未公开源码、初稿、本机路径甚至密钥。完整快照只留给自己备份；发给别人前，请用 `distill` 挑出要示范的轮次、剔除私有文件，再用 `audit-share` 扫一遍打出来的包，最后人工过一眼对话正文。比如你想分享的经验都在第一轮，且不需要附带任何项目文件：

```sh
cap pack mentor
cap distill mentor --turns 1 --workspace-mode none --public -o ../lesson.capsule
cap audit-share ../lesson.capsule
```

- **留心本地未提交的改动**：往现有目录挂载胶囊时，一旦遇到同名文件冲突默认会直接中止，防止误覆盖你的代码。在往重要仓库或论文目录导入前，建议先跑一下 `git status`，把还没提交的改动（包括未跟踪的新文件）提交或备份好。本软件基于 MIT 许可证按现状提供，不附带额外担保。详见[工作流分享与冲突处理](docs/WORKFLOW-SHARING.md)。

## 从源码构建

拉取仓库代码后进入根目录（日常开发需安装 Bun 1.4+）。仓库内已经附带了预编译好的 CLI 和插件入口，无需额外拉取上游客户端源码，就能直接跑通类型检查、操作系统沙箱核心测试，并打出本地安装包：

```sh
git clone https://github.com/agentcapsule/agent-capsule.git
cd agent-capsule
bun install --frozen-lockfile
bun run check
bun run test:sandbox -- "$(command -v bun)" test "$PWD/test/core.test.ts"
npm pack --ignore-scripts
```

打包完成后会生成 `agent-capsule-1.1.0.tgz`。如果维护者修改了内置的客户端适配层，需要先把环境变量 `CAPSULE_PI_RUNTIME` 和 `CAPSULE_DSH_RUNTIME` 指向固定 commit 的干净 Pi 与 DSH 源码目录，再执行 `bun run build` 重新生成 `lib/`。完整的源码检出、沙箱构建与逐字节一致性校验流程见[上游固定版本](src/projection-sources.ts)与[发行工作流](.github/workflows/release.yml)。

想把当前源码目录直接挂进本机的 CLI、DSH、Pi 和对话内 Skill 试用，在仓库根目录运行 `bun run dev:install` 即可。第一次从 npm 正式版切到本地源码版时，请先退出 DSH Desktop，装完重开一次桌面端，并在 Pi 里输入 `/reload` 重新加载扩展（详见[本地安装说明](INSTALL.md)）。

## 代码目录

| 目录 | 说明 |
| --- | --- |
| `.github/` | CI、GitHub Pages 与发版工作流 |
| `benchmark/` | Context-Bench 评测题、迁移场景与能力矩阵实测证据 |
| `docs/` | 底层协议规范、实测报告与 README 插画资源 |
| `examples/` | 免账号离线快速体验脚本与工作流示例 |
| `integrations/` | DSH 与 Pi 的原生聊天插件入口 |
| `lib/` | 随 npm 包发布的预编译 CLI、Worker、上下文投影与插件产物 |
| `scripts/` | 构建、沙箱测试、隐私检查与发版脚本 |
| `skills/` | Codex 与 Claude Code 使用的会话内 Capsule Skill |
| `src/` | 内容寻址存储、会话发现、跨端工具方言转换、分享与恢复核心引擎 |
| `test/` | 核心引擎、CLI、原生插件与文档契约回归测试 |

## 参与贡献

欢迎提 Issue、适配新的客户端、修 Bug 或顺手改进文档。反馈问题时请附上你的操作系统、对应客户端版本和复现步骤；可以先跑一下 `cap doctor` 自查环境，贴出诊断日志前记得删掉个人目录路径和私密对话内容。

提交 Pull Request 前，请确保通过 `bun run check` 类型检查以及改动涉及的沙箱测试。如果随 PR 提交示例工作流，请使用合成数据或确认可公开的对话记录，并提前跑通 `audit-share` 检查。

## 许可证与授权范围

本项目的核心引擎、插件、原创文档与插画均基于 [MIT 许可证](LICENSE) 开源。仓库内随附的部分 Letta Context-Bench 评测题与合成数据保留上游 Apache-2.0 授权（见[评测集来源声明](benchmark/NOTICE.md) · [评测集许可证](benchmark/context-bench/LICENSE)）。

文档中提及的第三方产品名称归各自权利人所有，仅用于说明兼容范围。

## 致谢

感谢 DeepSeek Harness、Pi、Codex 与 Claude Code 团队打造了这些趁手的日常工作环境，也衷心感谢拿着自己的真实论文、代码库和科研管线陪我们反复内测、一路挑刺和打磨体验的同学们与同事们。
