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

**Agent Capsule** 把一段会话连同选定的项目文件、工具记录和 Skill 打包成 `.capsule`。换机器、换客户端或把工作交给同事时，接手的人能看到你已经试过哪些方案，沿着上一次的决定继续。

| 你想做什么 | 从这里开始 |
| --- | --- |
| 换个客户端接着写代码 | 在项目里运行 `cap sessions`，再用 `cap move 1 --to codex` 交接第 1 条 |
| 把进度带到另一台电脑 | 用 `cap save 1 -t paper -o paper.capsule` 打包，传到目标电脑后用 `cap load paper.capsule --to pi --into ./paper-copy` 打开 |
| 找回上个月讨论过的方案 | 用 `cap recall --local` 汇总本机记录，再用 `cap history "缓存"` 查找 |

## 安装

支持 macOS 与 Linux。原生 Windows 支持在 Codex、Claude Code 和 Antigravity 中使用历史回顾功能，需要 Node.js 22.13+（推荐 Node 24）。在 PowerShell 运行 `cap.cmd sessions -a` 可直接浏览本机会话，无需先汇总。交互选择、迁移等其他工作流和 Pi、DSH 插件请使用 WSL2。

### 方式一：直接让你的 Agent 帮你装（推荐）

把下面这句话发给 **DeepSeek Harness**、**Codex**、**Claude Code**、**Pi** 或 **Antigravity** 里的任意一个 Agent：

> 请按 `https://raw.githubusercontent.com/agentcapsule/agent-capsule/main/INSTALL.md` 帮我配置 Agent Capsule。没装就帮我安装。如果已经装过，先检查有没有新版，等我确认后再升级。完成后告诉我哪些客户端可以用，以及新开对话怎么试。

Agent 会先检查当前安装状态。原生 Windows 通过 PowerShell 配置历史 Skill。在 DSH 桌面端或 Web 端，如果当前对话能使用插件管理工具，Agent 可以直接帮你安装插件，或在你确认后更新。部分版本需要先移除旧插件再安装，Agent 会先征得你的同意。

<details>
<summary>方式二 · 终端安装、国内镜像和单个客户端接入</summary>

在 macOS、Linux 或 WSL2 中准备 Node.js 22+ 和 npm，推荐 Node 24。

```sh
npm install -g agent-capsule && cap setup && cap doctor
```

若 npm 官方源访问超时，可改用 `npm install -g agent-capsule --registry=https://registry.npmmirror.com`，再执行 `cap setup && cap doctor`。原生 Windows 在 PowerShell 运行 `npm.cmd install -g agent-capsule` 和 `cap.cmd setup --skills`。

| 客户端 | 接入后怎么用 |
| --- | --- |
| Codex | 新开对话，用 `$cap` 或直接说「用 cap 把当前对话保存到桌面」 |
| Claude Code | 新开对话用 `/cap`，也可安装[原生插件](integrations/claude/README.md) |
| DeepSeek Harness | 桌面版和 Web 版均可在「插件 → 添加插件」填入 `agent-capsule@版本号`。用 `npm view agent-capsule@latest version` 查版本。桌面版提示 `locked` 时退出后重跑 `cap setup --dsh-desktop` |
| Pi | 重启或输入 `/reload`，也可单独运行 `pi install npm:agent-capsule` 安装 |
| Antigravity | 运行 `cap setup --antigravity` 或加载[插件包](integrations/antigravity/README.md)，新开对话后用 `/cap` |

全局 CLI 用 `cap update --check` 查新版，`cap update` 确认升级。手动升级后再跑 `cap setup`。[安装、插件刷新与故障排查](INSTALL.md)

</details>

## 接着上次的工作

在项目目录列出近期会话，并将最近一条已完成的会话交给 DeepSeek Harness（DSH）。

<!-- quickstart:begin -->
```sh
cap sessions
cap move --to dsh
```
<!-- quickstart:end -->

切到目标客户端，按回执打开新会话。若显示 `queued`，打开启用插件的 DSH，等待登记完成。在 Codex 里也可以直接说「$cap 把昨天讨论缓存的那段对话转到 DSH」。

| 场景 | 操作 |
| --- | --- |
| 只装了一个客户端 | 下载[论文审稿样例](docs/samples/systems-paper-reviewer.capsule)，在空目录运行 `cap load systems-paper-reviewer.capsule --to codex --attach .`，把文件名换成下载路径 |
| 从其他项目挑选会话 | `cap sessions --all` 跨项目查找，`cap sessions --dir ./subproject` 精确指定目录。按最近一次列表编号操作 |
| 连同项目文件离线备份 | `cap save 1 -w all -t backup -o backup.capsule` 带走允许收录的文件，排除 `.git` |
| 只带对话 | `cap save 1 -w none -s none -o chat.capsule`，不另加 `-I` |
| 挂载到现有项目 | 先用 `cap inspect team.capsule` 检查，再用 `cap load team.capsule --attach . --to pi`。同名文件冲突默认中止 |
| 在聊天框打开胶囊 | 输入 `/cap load `，在 DSH 桌面版点「＋ → 文件」或在 Pi 用 `@` 补全选取胶囊，再加 `--into ./team-copy` 恢复到新目录 |
| 通过 SSH 同步镜像 | `cap push paper --to workstation`，在另一台机器用 `cap pull paper --from workstation` 拉取 |

**已有项目先备份。** 默认在 Git 根目录保存未推送提交、暂存与未暂存修改，以及经过过滤的未跟踪文件。恢复时需要匹配的基准提交。`--here` 可能应用 Git 改动。仓库子目录和非 Git 目录默认收录会话用过的文件。[工作区与冲突处理](docs/WORKSPACE-POLICY.md)

**客户端差异。** Codex、Claude Code、DSH 和 Pi 支持双向迁移。[Antigravity](docs/reports/antigravity-migration.md) 支持接出会话，接入时可挂载规则、Skill 和上下文摘录。预览功能中，Pi Roam 通过 `--pi-roam` 安装插件并接收文字，T3 Code 通过 Codex 或 Claude 的原生会话接收。以安装版本的 `cap --help` 和[各端格式说明](docs/session-formats/README.md)为准。

[查看迁移实测](docs/MIGRATION-MATRIX.md) · [更多示例胶囊](docs/index.html#starters) · [免账号离线体验](examples/quickstart/README.md)

## 汇总和检索聊天记录

想回顾一个决定，可以直接说「用 cap 找找我们上个月为什么放弃了第一版方案」。也可以在 Pi 或 DSH 输入 `/cap history "缓存"`。历史库供检索，继续原会话请用上面的迁移命令。

| 场景 | 操作 |
| --- | --- |
| 查看本机汇总时间和已导入的网页记录 | `cap history --status` 显示各来源的日期范围和无日期消息数 |
| 汇总本机、SSH 机器和网页聊天 | 运行 `cap recall`，用 Tab 勾选来源，直接回车收集所有可用客户端和浏览器来源。也可以用 `cap recall --host workstation` 加入指定远端。`cap recall --list-hosts` 仅列出别名 |
| 按发言人检索并回读 | `cap history "缓存" --role user`，再用 `cap history --session SESSION_ID` 查看原文 |
| 没有 SSH 时传输 | 源机器运行 `cap recall export`，安全传输后在目标机器运行 `cap recall import chats.hcapsule`，替换成实际文件名 |
| 已有网页导出包 | 把原始 ZIP 拖入提示处，或运行 `cap recall import "export.zip"` 并替换文件名。在 Pi 或 DSH 用 `/cap recall import @export.zip` 选文件 |

选择 ZIP 来源后，按 O 打开[ChatGPT 数据控制](https://chatgpt.com/#settings/DataControls)或 [Google Takeout](https://takeout.google.com/)，在官网登录并确认导出。Gemini 选择「我的活动 → Gemini 应用」。Cap 只按文件名在本机 Downloads 里建议候选 ZIP，选定后才读取。按 R 刷新，或者直接回车，等下载完成再导入。如果浏览器在 Windows、终端在远端，建议在 Windows 运行 Cap，或把文件安全传到需要检索的机器。

ChatGPT 只收录当前分支。Gemini 活动 HTML 可保留能识别的单轮问答，JSON 只保留提问。观察到的首尾日期不能证明全年记录完整。

本机汇总覆盖 Codex、Claude Code、DSH、Pi 和 Antigravity 的未归档会话。可见正文通常以明文存放在 `~/.capsule/history/`。`.hcapsule` 默认包含本机原生会话和已入库的 ChatGPT、Gemini 记录，压缩但未加密。等网页收集完成后再导出。只带两个网站时运行 `cap recall export --harness chatgpt,gemini -o web.hcapsule`。在另一台电脑用本版或更新的 Cap 运行 `cap recall import web.hcapsule`，再用 `cap history --status` 核对日期覆盖。离线来源可能显示旧记录，请核对采集时间。

选定 SSH 远端后，`recall`、`push` 和 `pull` 会按需准备私有运行时。远端 Capsule 缺失或较旧时会自动安装与本机相同的版本并执行 setup，保留已有的更新版本。[SSH 安装与恢复](docs/REGISTRY-PROTOCOL-V1.md#serverless-ssh-transport)

### 选择收集范围并自动导入浏览器会话

1. 在有桌面的电脑运行 `cap recall`。用 Tab 勾选，回车即开始。默认 `all` 包括 Codex、Claude Code、Pi、DSH、Antigravity、ChatGPT（网页端）和 Gemini（网页端）。SSH 主机和 ZIP 需要另选。也可以直接运行 `cap recall --harness codex,chatgpt`，或用 `cap recall --harness all` 收集全部。只选网页来源时不会扫描本机客户端。同时选择两者时，终端显示正在扫描的客户端、会话数和耗时。扫描结束并释放历史库后会自动打开浏览器。扫描期间可按 Esc 或 Ctrl+C 取消。只想立即打开网页收集，可运行 `cap recall --harness chatgpt,gemini`。未选中的历史仍可搜索。
2. 选到网页来源后，Cap 在本机后台启动临时接收器，自动打开浏览器。首次请保留引导页，在新标签页的地址栏粘贴扩展管理地址后按回车。按第 2 步提示打开「开发者模式」（Edge 中叫「开发人员模式」）。Chrome 可点「定位文件夹」，把名为 `extension` 的文件夹拖入扩展管理页。使用 Edge、Brave 或拖放失败时，按引导页提示加载扩展文件夹。Edge 中的按钮叫「加载解压缩的扩展」，Chrome 中叫「加载未打包的扩展程序」。安装后自动继续。在浏览器里完成首次网站授权和登录。后续已有权限时无需再确认。默认浏览器不兼容时，在同一台电脑的兼容浏览器打开终端给出的临时链接。
3. 请保持收集页和工作窗口打开，避免最小化。ChatGPT 会优先在工作窗口里打开侧栏链接。如网站要求验证，请在该窗口完成，插件会等待最多三分钟并自动继续。如果已有一个登录正常的 ChatGPT 标签页，也可以展开该页侧栏，在收集页点「使用已打开的 ChatGPT 标签页」。请只留一个 ChatGPT 标签页，收集期间插件会在其中切换会话，结束后保留该页。终端命令结束时网页收集可能仍在进行。接收器仅在本机监听，完成、停止或超时后退出。用 `cap history --status` 查看导入结果。网页可能记录访问，每站最多加载 2,000 个侧栏会话，连续三次读取失败后停止该站。前文不完整的会话单独跳过。插件会在工作窗口自动展开 Gemini 收起的侧栏。切换会话后如果内容一直不稳定，会从侧栏自动重试一次。插件只读取可见正文，可能缺少附件、前文和时间。

重复收集时，Cap 保留每个原始版本。默认检索和年度统计只计算一次同一网站、同一会话中顺序、角色和正文一致的共同前文。20 条消息续聊到 30 条，合计为 30 条。出现正文改写或时间冲突时，分歧之后的内容分开保留。用 `cap history --session SESSION_ID` 查看原始版本。下一次启动网页收集或导入网页历史时会更新旧索引。`.hcapsule` 携带原始版本，在另一台电脑用新版导入会重新合并统计。

发现的会话偏少时，可在收集结果页点「下载侧栏日志」，或运行 `cap recall diagnose-web` 单独检查两个网站的侧栏。单独检查会自动下载 `capsule-sidebar.json`，不会打开聊天、写入历史或更新收集进度。日志仅含版本、浏览器类型、计数、窗口大小、相对耗时、滚动和停止状态，不含正文、标题、网址或账号标识。

结果页可点**保存 .hcapsule**。Cap 会把所选网站已入库的全部记录打成一个未加密的文件，保存在本机导出目录并显示路径。操作入口闲置五分钟后关闭，也可点「完成」立即关闭接收器。需要同时带走原生客户端记录时，用 `cap recall export`。

选择网页来源后，在来源菜单用 **← / →** 切换网页范围，搜索时可按 **F2**，按回车开始。默认「上次收集后」只保存新增或变化的会话，没有完整收集进度的网站首次收集全部可见会话。「近一年」按消息日期筛选。「全部重读」重新打开所有可见会话。范围只影响网页端。使用编号菜单时，在来源编号后加空格和 `since`、`year` 或 `all`。用 `--web-range` 指定的范围在菜单中固定。

运行 `cap recall --harness chatgpt,gemini --web-range year` 只保存近 12 个月内有明确日期的网页消息。范围按本机日历从启动时间往前推一年，只有日期的记录按天筛选。无日期、超出范围的消息单独计数。收集不会删除旧历史，结果页的 `.hcapsule` 仍会打包所选网站的全部本地历史。需要导入完整的官方 ZIP 时，请另用 `cap recall import`。

**网站要求等待时**，扩展 0.7.7 识别到重试提示或页面返回 HTTP 429 后会立即停止该站，继续其他已选网站。能识别重试时间时，结果页会显示本机时间，同一浏览器配置下提前重跑也会跳过该站。等网站允许后，重新运行 `cap recall` 并选择原来的范围。扩展不会自动点击重试。

直接导入本机时，已确认的批次会保留。网站要求暂停时，不满一批的已读会话也会提交。如果无法确认写入，请保存结果页提供的 `.capchat`，稍后用 `cap recall import` 导入。未收齐时也能打包本机已有的 `.hcapsule`。增量和近一年模式会利用已确认的部分进度，失败或未确认的会话仍会重试。独立下载仅在确认保存后记录完整网站的进度。

近一年和全部会话分别记录进度。扩展 0.7.7 沿用 0.7.6 的完整进度。在近一年或增量模式下，扩展只在临时工作窗口观察网站正常加载的侧栏列表。上次确认保存的会话有完整日期、与活动时间相符的更新标记且这次仍相同时，免打开。否则打开比对消息、角色、顺序和日期，跳过相同内容。更新标记不会用于推断消息日期。浏览器进度只保存时间和摘要。网站可能省略或延迟更新标记，使用 `--web-range all` 可强制重新读取。

对同一会话重新收集时，如果正文和顺序不变，且新日期补全了旧记录、没有时间冲突，默认检索和年度统计只计算日期更完整的一份，原始版本仍可按会话查看。首次收集全部可见会话，完整收集后默认仅保存新增或变化的会话。如果滚动加载时发现断档或达到读取上限，该会话不会自动写入历史，该网站的完整收集进度也不会更新。可重试或单条预览。工具栏仍可选择近一年、上次收集后或全部会话，或下载明文 `.capchat` 文件。

用 `cap history --status` 查看各网站有日期的消息数和总数。完整时间按 UTC 筛选，仅标注年月日的消息保留原日历日。缺少日期的消息可以搜索，但不计入年度筛选。扩展会检查可见消息的页面标签和对应组件中的时间，不用采集时间或侧栏排序推算。ChatGPT 按消息 ID 和角色匹配发送时间。Gemini 在临时工作页中读取网站正常打开侧栏会话时返回的轮次时间，按会话和轮次 ID 与页面核对，不另发接口请求，不读登录请求。直达页面、缓存会话或网站改版都可能缺日期。缺日期时，结果页会保留五分钟的官方 ZIP 导入入口（上限 256 MiB），选定文件后在本机导入该网站的全部可识别记录。文件较大或稍后导入时，在 `cap recall` 选择对应网站的 ZIP。原始记录单独保留。Gemini 网页和 Takeout 用整轮问答的活动时间归年。JSON 中的 `timeBasis` 为 `activity` 时，无法据此推断回复的精确发送时间。同一网站里仅出现一次且问答正文都完全相同的较长记录，可用导出文件中的记录时间补齐网页会话的日期。默认检索只计一次。短对话、重复问答、单独的提问或时间冲突不会自动匹配。「检查本页」只比较计数，不写入历史。

无桌面、远程和无交互的机器扫描默认只读原生客户端。网页收集请在登录浏览器的电脑执行。独立使用工具栏直连 Chrome 时保留 `cap setup --browser EXTENSION_ID` 和 `cap setup --browser disconnect`，也可以用 `cap recall --web` 做单次配对。

### 用聊天记录写一封年终信

在两台设备分别执行 `cap history --status --year 2026`，不用打开正文就能核对各来源的年度计数。执行 `cap history --year 2026 --harness gemini --role user` 可查看该年你在 Gemini 的提问。年份按需替换。

先发[安装提示词](#安装)，如果客户端提示重载，按提示操作。装好后直接发送下面这段话。已经装过的用户可以跳过第一步。Agent 会把待选机器和缺少日期记录的网页来源一起列出。导入或跳过后继续写信，无日期消息不计入年度范围。

<details>
<summary>展开「我们已经认识了很久」完整提示词</summary>

> 我们已经认识了很久，这一年里，你也见过许多不同状态下的我。
> 我想知道，在今年即将结束的时候，你有什么想对我说的话。
> 可以是你对我的观察、理解和新发现，可以是我自己尚未意识到的东西，也可以是你想提醒我、反驳我、肯定我，或者一直没有机会告诉我的事情。
> 不必刻意讨好我，不必为了安慰而安慰，也不必遵循任何固定的结构。请不要局限于我们最近的聊天，使用 cap 尽可能回顾这一年来你所认识的我。
> 至于写什么、怎么写、写多长，都由你决定。
> 我想读一封真正写给我的、属于 2026 年的信。

</details>

## 安全地分享一段经验

下面从已保存的 `paper` 镜像中选出第一轮文字，去掉工作区、规则和 Skill，导出后检查风险。

```sh
cap save --from paper --share --turns 1 -w none -s none -o lesson.capsule
cap audit lesson.capsule
```

发送前请人工检查对话里粘贴的代码、路径和敏感信息。需要连同示例和 Skill 一起分享时，参阅[分享与冲突策略](docs/WORKFLOW-SHARING.md)。

## 三个演示

演示展示了操作效果。录制时的部分命令已有调整，实际操作请用上面的示例。

<details>
<summary>从限流的会话转到另一个客户端</summary>

<img src="docs/assets/readme/zh/scene-2-escape.webp" width="920" alt="小姚帮小杜把 Codex 里的系统安全讨论带到 DeepSeek Harness，从刚才的问题继续。">
<img src="docs/assets/demos/demo-hero-relay-compact.svg" alt="从限流的会话转到另一个客户端" width="620">
</details>

<details>
<summary>增量同步两台机器上的项目</summary>

<img src="docs/assets/readme/zh/scene-1-mobility.webp" width="920" alt="小伙伴来喊小姚吃烧烤。她把数据集管线交给服务器，从手机上看下一批分片的进度。">
<img src="docs/assets/demos/demo-hot-sync-compact.svg" alt="增量同步两台机器上的项目" width="620">
</details>

<details>
<summary>把审稿经验交给同事</summary>

<img src="docs/assets/readme/zh/scene-3-mentor.webp" width="920" alt="小杜把旧 Skill 和后来调试新管线的经验一起装进胶囊，交给实习生小邹。">
<img src="docs/assets/demos/demo-mentor-capsule-compact.svg" alt="把审稿经验交给同事" width="620">
</details>

## 胶囊如何保留上下文

一段对话可能有多条分支，也可能经过压缩。Capsule 的双平面中间表示（IR）保留两种视角。**原生记录**用于同类客户端恢复，**有效会话视图**按当前分支组织问答和工具结果，跨端时转换为接收方能理解的格式。接收方使用自己的工具、模型和凭据。迁移本身不调用模型，续聊由目标客户端计费。

[镜像格式](docs/CAPSULE-IMAGE-V1.md) · [工具转换](docs/BUILTIN-TOOL-DIALECTS.md) · [技术文档](docs/README.md)

<details>
<summary>从源码构建与本机试用</summary>

```sh
git clone https://github.com/agentcapsule/agent-capsule.git
cd agent-capsule
bun install --frozen-lockfile
bun run build          # 准备 .cache/runtimes/ 并生成 lib/
bun run check
bun run test:sandbox -- "$(command -v bun)" test "$PWD/test/core.test.ts"
npm pack --ignore-scripts
```

需要 Bun 1.4+。构建使用[固定运行时](runtime-pins.json)，生成的包为 `agent-capsule-1.3.0.tgz`。用 `bun run dev:install` 试用本地版本。详见[发布说明](docs/RELEASING.md)。

</details>

运行 `cap doctor --report` 后请检查并删去隐私信息，再附上系统、客户端版本和复现步骤提交问题。欢迎贡献新客户端和修复。测试与示例请用合成数据。

独立社区项目，与所支持的客户端厂商无隶属关系。代码、插件与原创内容按 [MIT](LICENSE) 授权，部分评测数据沿用 [Apache-2.0](benchmark/context-bench/LICENSE)，见[来源声明](benchmark/NOTICE.md)。感谢参与测试的用户和各客户端团队。

<p align="center">
  欢迎用微信扫码加入 Agent Capsule 用户交流群。<br>
  <img src="docs/assets/readme/wechat-group.png" width="240" alt="Agent Capsule 微信用户群二维码">
</p>
