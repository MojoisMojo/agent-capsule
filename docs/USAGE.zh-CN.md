# Agent Capsule 使用指南

[快速上手](../README.zh-CN.md#快速上手) · [English](USAGE.md)

## 接入客户端

### 在 Agent 里

选一句[安装提示词](../README.zh-CN.md#安装和更新)发给 Agent，默认安装正式版。原生 Windows 迁移、办公聊天汇总和网页批量采集需要 1.4 或更高版本。

按提示授予所需权限。装好后可以直接说你想做什么。

| 客户端 | 第一句可以怎么问 |
| --- | --- |
| Codex | 「用 cap 列出这个项目最近的对话。」 |
| [Claude Code](../integrations/claude/README.md) | 「用 cap 找一下之前在 Codex 里讨论登录超时的那次对话。」 |
| [DeepSeek Harness](../integrations/dsh/README.zh-CN.md) | 在桌面版或 Web 启用插件后，问「用 cap 汇总这台电脑上的聊天。」 |
| Pi | 按提示输入 `/reload` 或重启，再问「用 cap 把刚才的对话保存到桌面。」 |
| [Antigravity](../integrations/antigravity/README.md) | 「用 cap 把这段对话带到 Codex 继续。」[接收时可挂载项目上下文](reports/antigravity-migration.md)，不会创建原生聊天。 |

还没有对话可以试？用下面的[审稿样例](#体验样例)。更新时，直接问「帮我查一下 cap 有没有新版」。

### 其他 Agent

只要 Agent 能在本机运行 cap，就可以在当前对话里[汇总和回查聊天](#日常汇总与回查)，也可以请它写年终信。读写这个客户端自己的会话需要[原生支持](MIGRATION-MATRIX.md)。

客户端支持 Skill 时，可以让 Agent 安装[通用 Skill](../skills/agent-capsule)。手动导入时，把 [SKILL.md](../skills/agent-capsule/SKILL.md) 和 [recall/README.md](../skills/agent-capsule/recall/README.md) 按原目录结构放在 `agent-capsule/` 下，用客户端的导入功能安装，或复制到它指定的技能目录。只支持单文件导入时，选 `SKILL.md` 即可。已有旧版时，沿用原来的安装方式和目录更新，保留自定义文件。

按需重新加载，在新对话的技能列表中确认 `agent-capsule`。

客户端不支持 Skill 时，Agent 默认把两份文档保存在 `~/.config/agents/skills/agent-capsule/`。如果你指定只装在当前项目，则保存在项目根目录下的 `.agents/skills/agent-capsule/`。新对话里可以让 Agent 直接读取其中的 `SKILL.md`。

要验证 Agent 能否调用 cap，问它「帮我查一下本机的 Agent Capsule 版本」。

### 在终端里

[原生 Windows](#原生-windows) 请按下方 PowerShell 步骤操作。macOS、Linux 或 WSL 下，[一行安装命令](../README.zh-CN.md#安装和更新)会依次安装 CLI、用 `cap setup` 配置客户端，再用 `cap doctor` 检查结果。DSH 提示 `locked` 时，先退出桌面版，再运行 `cap setup --dsh-profile desktop`。只配置 Pi 用 `pi install npm:agent-capsule`，只配置 Antigravity 用 `cap setup --antigravity`。

用 `cap update --check` 检查当前渠道的更新，运行 `cap update` 确认升级。手动升级后重跑 `cap setup`。若 npm 超时，在安装命令的第一个 `&&` 前加上 `--registry=https://registry.npmmirror.com` 再试。[安装与更新细节](../INSTALL.md)

在运行会话的电脑上用 `cap setup --pi-roam` 配置 [Pi Roam](../integrations/pi-roam/README.md)。面板支持迁移文字。要回查聊天，启用 **Home folder skills**，在对话里提及 `@cap`。旧版只装了面板时，按[其他 Agent](#其他-agent) 的步骤导入通用 Skill。

[T3 Code](session-formats/t3code.md#receive-in-t3-code) 通过 Codex 或 Claude Code 接收会话。用 `cap move --help` 查看可用目标。

## 日常汇总与回查

**在 Agent 里**，先说「用 cap 汇总这台电脑上的聊天」。结果会列出收录的客户端、会话和本机办公账号数。接下来可以直接追问。

- 「上次我们为什么选了这个缓存方案？找出当时讨论的原话。」
- 「三月聊过多少个会话？列出标题，按话题分组。」
- 「别的项目也遇到过这个超时错误吗？当时是怎么解决的？」
- 「按时间梳理一下最近两周登录流程改了什么，标出还没定下来的事。」
- 「找到上周修重试逻辑的那次编程会话，我想回到原来的项目接着做。」

**在终端里**，先汇总，再按关键词找自己说过的话。把最后一行的 `SESSION_ID` 换成结果里的会话编号。

```sh
cap recall --local
cap history "缓存" --role user
cap history --session SESSION_ID
```

**按月浏览**　`cap history --since 2026-03-01 --until 2026-04-01` 列出 3 月有消息的会话，按 UTC 计算，不含 4 月 1 日和无日期的消息。每条结果显示可用的会话标题和当月消息预览。加 `--json` 后，用 `nextOffset` 的值作为下一页的 `--offset`，直到返回 `null`。各页的会话条数相加就是总数，单条结果里的 `count` 表示当月消息数。

**汇总范围**　默认扫描本机的 Codex、Claude Code、Pi、DSH、Antigravity、Qoder 桌面和 CLI，以及 WorkBuddy、千问办公和百度搭子个人版。跳过未安装的客户端，办公助手默认收录所有本机账号。桌面环境下，结果还会附上一个 5 分钟内有效的[网页收集链接](#导入网页聊天)。链接默认选中 ChatGPT、Gemini 和豆包。点开后才会启动网页收集。

### 办公助手

**在 Agent 里**，可以缩小范围，例如「用 cap 只汇总 Codex 和 WorkBuddy 的聊天」。想只收一个办公账号，可以让 Agent 帮你按账号短编号选择。

**在终端里**，用 `cap recall --local --harness codex,workbuddy` 混选。只收一个账号时，用 JSON 回执里的 12 位短编号替换 `ID`，例如 `cap recall --local --harness workbuddy --profile ID`。用 `cap recall import chat.json --harness doubao` 导入豆包记录。[账号与文件格式](OFFICE-RECAP.md)

## 体验样例

下载[论文审稿样例](samples/systems-paper-reviewer.capsule)，用它体验一次导入。

**在 Agent 里**，把文件位置告诉 Agent，问「用 cap 检查这个样例，告诉我里面有几轮问答」。看到 4 轮后，可以接着说「把它导入一个新的 Codex 项目，告诉我在哪里打开」。

**在终端里**，请先安装 Codex CLI，再到下载目录运行下面两条命令。

```sh
cap inspect ./systems-paper-reviewer.capsule
cap load ./systems-paper-reviewer.capsule --to codex --into ./review-demo
```

第一步会显示 `4 turns`，第二步会给出续聊命令。运行后就能在 Codex 里打开这段对话。[免账号离线体验](../examples/quickstart/README.md)

## 原生 Windows

**在 Agent 里**，选一句[安装提示词](../README.zh-CN.md#安装和更新)发给 Agent。要在 Windows 上原生迁移会话，请选 1.4 或更高版本。早期版本可以在 Windows 上汇总聊天，在 WSL2 中迁移会话。

**在终端里**，准备 Node.js 22.13+（推荐 24）和 npm。在 PowerShell 中执行以下命令，保留 `@latest` 安装正式版，换成 `@next` 安装预览版。

```powershell
npm.cmd install -g agent-capsule@latest
cap.cmd setup
cap.cmd --version
```

汇总和检索本机聊天时，运行以下两行。

```powershell
cap.cmd recall --local
cap.cmd history "缓存"
```

**迁移会话（1.4 起）**，先用 `cap.cmd doctor` 检查客户端。在发送端的项目目录运行前两条命令，用一条已完成会话的编号替换 `1`。将归档文件安全传到接收端，在文件所在目录运行最后一条命令。

```powershell
cap.cmd sessions
cap.cmd save 1 -t handoff -w all -o ..\handoff.capsule
cap.cmd load .\handoff.capsule codex --into .\restored
```

按输出的 PowerShell 命令续聊。若项目声明了需要重新生成的文件，可另行配置[原生 Windows 沙箱重建](../INSTALL.md#optional-native-windows-rebuild)。

## 跨设备交接

**在 Agent 里**，说「用 cap 把这段对话和项目文件打包到项目目录外，方便我换台电脑继续」。把文件私下传到另一台电脑，再告诉那里的 Agent 文件位置和目标客户端，例如「用 cap 把这个胶囊恢复到新目录，在 Codex 里继续」。

打开文件时，在 DSH 桌面版点「＋ → 文件」，或在 Pi 用 `@` 选择胶囊，再说「帮我恢复到一个新目录」。

**在终端里**，按以下步骤交接。

1. **选择会话。** 用 `cap sessions --all` 跨项目查找，或用 `cap sessions --dir ./subproject` 指定目录。用最近一次列表里的编号，标有 `skipped` 的行不能选。
2. **留一份私人副本。** 用 `cap save 1 -w all -t handoff -o ../handoff.capsule` 把第 1 条会话和允许收录的项目文件存到项目外。省略 `-w all` 时，[Git 根目录默认保存增量](WORKSPACE-POLICY.md#saving-and-restoring-a-git-delta)，其他目录默认保存会话用过的文件。恢复增量需要匹配的基准提交，尤其在用 `--here` 应用改动前请备份本地修改。
3. 在另一台电脑安装 Capsule，把 `handoff.capsule` 安全传过去，在文件所在目录运行 `cap load ./handoff.capsule --to codex --into ./project-copy`。按提示运行续聊命令。这里的 `-w all` 包含未提交的文件改动，不含 `.git`。

### 其他打开方式与选项

- **不带文件和 Skill。** 用 `cap save 1 -w none -s none -o ../chat.capsule`。对话里仍可能有私密的工具输出。只想把几轮问答交给同事时，参阅[分享指南](WORKFLOW-SHARING.md)。
- **挂载到已有项目。** 只加载可信文件，先用 `cap inspect ./team.capsule` 查看内容。在目标项目中运行 `cap load ./team.capsule --attach . --to pi`，遇到同名文件冲突默认中止。

## 分享解决方案

**在 Agent 里**，试试「用 cap 把刚才解决缓存问题的那轮问答打包成纯文字胶囊，帮我检查有没有敏感信息」。

**在终端里**，先在项目目录用 `cap sessions` 核对编号。下面只分享第 1 条会话中第一轮问答的文字，去掉项目文件、规则和 Skill。

```sh
cap save 1 --share --turns 1 -w none -s none -o ../lesson.capsule
cap audit ../lesson.capsule
```

[多轮分享与附带 Skill](WORKFLOW-SHARING.md)

## 跨设备检索

**在 Agent 里**，说「用 cap 找找这台电脑和工作站上关于缓存的讨论」，再选择工作站。没有 SSH 时，让 Agent「把聊天历史打包，方便我在另一台电脑上查」。传过去后告诉另一台电脑的 Agent「用 cap 导入这个历史包」。

**在终端里**，运行 `cap recall` 选择来源，直接回车汇总本机。用 `cap recall --list-hosts` 只看别名，或用 `cap recall --host workstation` 同时汇总本机和指定工作站。SSH 只读取远端支持采集的编程客户端，连接前请确认所选主机允许[准备运行环境并安装或更新 Capsule](REGISTRY-PROTOCOL-V1.md#serverless-ssh-transport)。用 `cap history --status` 查看上次汇总时间。

没有 SSH 时，在源设备运行 `cap recall export -o chats.hcapsule`。默认打包本机可导出的编程和办公记录，以及已入库的网页、豆包和百度搭子企业版记录。加 `--index` 同时更新本机索引。把文件传到另一台电脑后，运行 `cap recall import chats.hcapsule`。历史包供检索，想在客户端侧栏续聊，请用[会话胶囊](#跨设备交接)。

### Pi 和 Pi Roam 历史

经典 Pi 按磁盘上最后保存的节点确定当前分支。运行 `cap recall --local --harness pi` 刷新，再用 `cap history --harness pi` 找到主会话编号。默认搜索和年度统计只看当前分支。

- 用 `cap history --branches MAIN_ID` 列出这段会话的其他分支，或用 `cap history "关键词" --branches MAIN_ID` 只搜这些分支。把编号代入 `cap history --session BRANCH_ID`，即可从共同的开头读到该分支末尾。
- 当前分支没有可见文字时，用 `cap history --harness pi --include-internal` 找其他分支。**其他分支也以明文保存，并随 Pi 历史导出或通过 SSH 收集**，分享前请检查旧版本里的内容。[分支与编辑规则](session-formats/pi.md#offline-history)

Pi Roam 需要在本机显式选择。只收集 Roam 时运行 `cap recall --local --harness pi-roam`。也可以和其他本机编程、办公客户端一次收集，例如 `cap recall --local --harness pi,pi-roam,codex --json`。要用这些会话生成年总，把回执中的 `directory` 交给 Recap 技能作为已有快照。每次采集都会更新 `manifest.json`，分次采集不会合并清单。

用 `CAPSULE_PI_ROAM_INSTANCE` 选择实例。收集器只读访问原库，把最近一次重置后可见的用户和助手文字以明文保存到本机，包括压缩前的文字。编辑和省略仍然生效。用 `cap history --harness pi-roam` 检索，用 `cap history --branches MAIN_ID` 查看其他已验证的分支。**共享会话可能有多位真人发言，离线记录无法确认哪些话是你说的。** 用于个人回顾前请核对来源，避免把他人的话归给自己。

默认扫描、`--harness all`、SSH 和历史导出均跳过 Roam。迁移时只传递当前有效文字和必要的上下文摘要。回溯出的旧文字和其他分支不会发给接收端。刷新会把失效记录移出搜索结果，旧的本机明文文件可能仍然存在。[收集范围和限制](session-formats/pi-roam.md#local-history)

## 导入网页聊天

**在 Agent 里**，点开本机汇总结果里的链接，也可以说「用 cap 收集 ChatGPT、Gemini 和豆包的网页聊天」。只在 Mac 的 Safari 登录时，可以说「用 Safari，只收 Gemini 网页端近一年的聊天」。已有官方 ZIP 的话，直接告诉 Agent 文件位置，请它导入，无需解压。

**DeepSeek 网页版**

1. 打开 [DeepSeek](https://chat.deepseek.com/)，点左下角头像 → **系统设置** → **数据管理**。
2. 在「导出所有历史对话」一栏点 **导出**，稍等片刻。按钮变成 **下载** 后，点它保存 ZIP。已有「下载」按钮时可直接点击。
3. 回到当前对话，说「请导入这个 DeepSeek 网页 ZIP，接着做回顾」。给出本机文件路径，或附上 ZIP，无需解压。记录私密时优先用本机路径。也可以先用已有记录继续，稍后再补。

在终端运行 `cap recall import "deepseek.zip" --harness deepseek`，文件名换成实际路径。已解压时可直接导入 `chat_sessions` 目录或旧版 `conversations.json`。用 `cap history --harness deepseek` 查看网页记录，`dsh` 对应本机 DeepSeek Harness。

**在终端里**，用 `cap recall --harness chatgpt,gemini,doubao-web` 主动打开浏览器，或运行 `cap recall` 选择网站和时间范围。已有 ZIP 时，在下载目录运行 `cap recall import "export.zip"`，把文件名换成自己的。

### 从浏览器收集

| 想收集的内容 | 命令 |
| --- | --- |
| ChatGPT、Gemini 和豆包，使用浏览器扩展 | `cap recall --harness chatgpt,gemini,doubao-web` |
| 豆包网页版，使用浏览器扩展（试用） | `cap recall --harness doubao-web` |
| 仅 ChatGPT 近一年，使用浏览器扩展 | `cap recall --harness chatgpt --web-range year` |
| ChatGPT 和 Gemini，使用 Mac 上的 Safari | `cap recall --safari` |
| 仅 Gemini 近一年，使用 Safari | `cap recall --safari --harness gemini --web-range year` |

两种方式都支持 `--web-range`。默认 `since` 首次收集侧栏可见的全部会话，以后只保存新增或变化的内容。`year` 只收过去 12 个月有日期的消息，`all` 重新读取全部可见会话。扩展和 Safari 各自记录进度，写入同一份 History。

扩展、来源菜单直接回车和 `cap recall --harness all` 默认选中 ChatGPT、Gemini 和豆包。只想收集**豆包网页版**时，单独选择 `doubao-web`。豆包工作和 CLI 文件继续用 `doubao` 导入。

收集完成后，用 `cap history --harness doubao-web` 检索。

#### Chrome、Chromium、Edge 和 Brave

主动选择网站时，Cap 优先使用这四种浏览器中设为默认的那一个，必要时会查找本机其他兼容浏览器。手动点开链接后若进入 Firefox 或 Safari，点「复制本页链接」，在同一台电脑的兼容浏览器中打开。链接仅供本机使用，五分钟内有效。

首次安装时，保留引导页，按以下步骤操作。

1. 点「复制管理页地址」，在新标签页的浏览器地址栏粘贴，按回车。
2. 在扩展管理页打开「开发者模式」。Edge 中叫「开发人员模式」。
3. 回到引导页，任选一种方式安装。
   - **拖入文件夹**。点「定位文件夹」，从文件管理器把整个 `extension` 文件夹拖到扩展管理页。macOS 的 Finder 会选中隐藏目录下的这个文件夹。如果拖不进去，改用下面的方法。
   - **复制路径**。点「复制文件夹路径」，回到扩展管理页点「加载未打包的扩展程序」。Edge 中叫「加载解压缩的扩展」。在弹出的文件夹选择框中粘贴路径并确认。
     - Windows 在选择框的地址栏粘贴，按回车，再点「选择文件夹」。
     - macOS 按 Cmd + Shift + G，粘贴后按回车，确认选择 `extension` 文件夹。
     - Linux 桌面按 Ctrl + L，粘贴后按回车，确认选择 `extension` 文件夹。

从本机汇总链接进入时，回到引导页，勾选要收集的网站，点「开始收集」。如果已在命令里指定网站，安装后会自动继续。授权访问所选网站，按提示登录。保持收集页和工作窗口打开，直到浏览器显示结果。

使用官方 ZIP 时，无需安装扩展。在「导入官方 ZIP」里点网站名称，按提示导出。回到刚才的对话，把 ZIP 交给 Agent。Agent 在这台电脑上时，发本机路径即可，也可以直接附上原始 ZIP，无需解压。

扩展在后台分批写入 History。本机正忙或暂时没收到回执时，扩展会继续读其他会话并自动重试。某条会话格式异常时，其余会话仍可入库。网站要求暂停时，扩展先处理其他网站。轮到该网站时若还需等待超过 15 秒，页面会提示下次可收集的时间。

**出现「待补录」时**，请在关闭页面前保存下方的 `.capchat` 文件。文件含未加密的聊天正文，请妥善保管。标为「会话格式异常」的记录请重新收集。排查问题时只需分享页面日志，里面只有计数、版本和运行状态。

- **在 Agent 里**，告诉本机 Agent 文件放在哪里，让它补录到 History 并保留变更版本。
- **在终端里**，进入下载目录，运行 `cap recall import "capsule-chats-1.capchat" --on-conflict keep-both`，把文件名换成实际名称。相同记录会自动去重。

#### 在 Mac 上使用 Safari

即使 Safari 是默认浏览器，也要明确指定 `--safari`。无需安装扩展。请在 Mac 本机运行，其他客户端和 SSH 来源分开收集。

1. 在 Safari「设置 → 高级」勾选「显示网页开发者功能」，再在菜单栏「开发」勾选「允许来自 Apple 事件的 JavaScript」。勾选一次后会保留，随时可以关闭。
2. macOS 询问时，允许运行命令的应用控制 Safari。之前拒绝过，可在「系统设置 → 隐私与安全性 → 自动化」中修改。此权限可以控制网页，只授权给可信应用。
3. 保持终端和新开的 Safari 窗口打开。在这个窗口按需登录或完成验证，等终端显示收集结果。如果命令因权限不足退出，开启相应权限后重新运行原命令。

#### 核对结果与迁移

浏览器会保留 ChatGPT、Gemini 和豆包侧栏可见的会话标题。ChatGPT 官方导出也可以提供标题。Gemini Takeout 按活动记录提问，无法还原原会话名。旧记录缺少标题时，可以用新版扩展或 Safari 重新收集。

用 `cap history --status` 查看每个网站的消息数和日期覆盖情况。等收集完成后，用 `cap recall export --harness chatgpt,gemini -o web.hcapsule` 导出两个网站的历史，包括此前收录的记录。文件未加密，请私下传输。

通过 SSH 或在无桌面的服务器上运行时没有收集链接。在主力电脑上收一次即可，服务器需要这些记录时导入 ZIP 或 `.hcapsule`。

遇到限流时，每个网站最多自动重试两次。仍有未读会话时，按提示在允许的时间后选择相同范围续收，或改用官方 ZIP。

### 从官方 ZIP 导入

从 [ChatGPT 数据控制](https://chatgpt.com/#settings/DataControls) 或 [Google Takeout](https://takeout.google.com/)（我的活动 → Gemini 应用）下载 ZIP，按上面的方式直接导入。无日期的消息可以搜索，不计入年度统计。

已有解压文件时，终端也支持 `cap recall import conversations.json`（ChatGPT 多个分卷可传目录）、`cap recall import MyActivity.html`（Gemini 单轮问答）或 `cap recall import MyActivity.json`（仅提问）。扩展预览文件用 `cap recall import chat.capchat`。

## 隐私与分享

本机历史以明文保存，`.hcapsule` 未加密，请私下传输。只恢复可信的会话胶囊。即使审计通过，分享前也请检查选中的对话和工具输出里有没有密钥、代码或私人路径。

## 操作演示

以下录屏中的部分命令已经变更，操作请以上文示例为准。

[换客户端续聊](assets/demos/demo-hero-relay-compact.svg) · [跨设备同步改动](assets/demos/demo-hot-sync-compact.svg) · [分享审稿经验](assets/demos/demo-mentor-capsule-compact.svg)
