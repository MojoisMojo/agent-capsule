# Agent Capsule 使用指南

[快速上手](../README.zh-CN.md) · [English](USAGE.md)

## 接入客户端

在客户端所在的环境里安装。独立插件可以直接在聊天框里用，终端里的 `cap` 需另行安装。详见[安装与更新](../INSTALL.md)。

| 客户端 | 装好后怎么用 |
| --- | --- |
| Codex | 新开对话，试试「$cap 把当前对话保存到桌面」。 |
| Claude Code | 新开对话用 `/cap`，也可安装[原生插件](../integrations/claude/README.md)。 |
| DeepSeek Harness | [启用桌面版或 Web 插件](../integrations/dsh/README.zh-CN.md)后输入 `/cap sessions`。终端安装提示 `locked` 时，退出桌面版再运行 `cap setup --dsh-profile desktop`。 |
| Pi | 重启或输入 `/reload`。只给 Pi 安装可用 `pi install npm:agent-capsule`。 |
| Antigravity | 运行 `cap setup --antigravity` 或加载[插件](../integrations/antigravity/README.md)，新开对话用 `/cap`。[支持导出会话](reports/antigravity-migration.md)，接入时可挂载规则、Skill 和上下文摘录，不会创建原生聊天。 |

在 macOS、Linux 或 WSL2 用 `cap update --check` 检查全局 CLI 版本，运行 `cap update` 确认升级。手动升级后重跑 `cap setup`。若 npm 超时，可用国内镜像 `npm install -g agent-capsule@latest --registry=https://registry.npmmirror.com`，再运行 `cap setup && cap doctor`。

**预览版与源码。** 在 `1.3.1-dev.2` 和 `next/1.4` 中，[Pi Roam](../integrations/pi-roam/README.md) 只迁移文字，[T3 Code](session-formats/t3code.md#receive-in-t3-code) 通过 Codex 或 Claude Code 接收会话。用 `cap move --help` 查看当前版本可用的目标。

## 体验样例

**只有 Codex，或还没有会话？** 下载[论文审稿样例](samples/systems-paper-reviewer.capsule)，在下载目录查看胶囊信息，再把四轮问答导入新的 Codex 项目。

```sh
cap inspect ./systems-paper-reviewer.capsule
cap load ./systems-paper-reviewer.capsule --to codex --into ./review-demo
```

第一步会显示 `4 turns`，第二步会给出续聊命令，照着运行就能在 Codex 里打开这段对话。[免账号离线体验](../examples/quickstart/README.md)

## 原生 Windows

准备好 Node.js 22.13+（推荐 24）和 npm。在 PowerShell 中安装正式版并配置 Skill，即可在 Codex、Claude Code 和 Antigravity 中回顾聊天记录。

```powershell
npm.cmd install -g agent-capsule@latest
cap.cmd setup --skills
```

用 `cap.cmd recall --local` 汇总本机记录，再用 `cap.cmd history "缓存"` 搜索。汇总会以明文保存私人聊天。

**迁移会话。** 先检查 `cap.cmd load --help` 是否列出 `--into`。如果没有，请[从当前分支构建](README.md#build-from-source)并[安装生成的包](../INSTALL.md#native-windows)，再使用下面的命令。运行 `cap.cmd setup` 和 `cap.cmd doctor` 配置并检查本机客户端。用 `cap.cmd sessions -a` 可以跨项目浏览本机会话，无需先汇总历史。

在发送端的项目目录运行前两条命令，用一条已完成会话的编号替换 `1`。将归档文件安全传到接收端，在文件所在目录运行最后一条命令。

```powershell
cap.cmd sessions
cap.cmd save 1 -t handoff -w all -o ..\handoff.capsule
cap.cmd load .\handoff.capsule codex --into .\restored
```

按输出的 PowerShell 命令续聊。迁移无需 WSL2 或沙箱。若项目声明了需要重新生成的文件，可另行配置[原生 Windows 沙箱重建](../INSTALL.md#optional-native-windows-rebuild)。

## 跨设备交接

1. **选择会话。** 用 `cap sessions --all` 跨项目查找，或用 `cap sessions --dir ./subproject` 指定目录。用最近一次列表里的编号，标有 `skipped` 的行不能选。
2. **留一份私人副本。** 用 `cap save 1 -w all -t handoff -o ../handoff.capsule` 把第 1 条会话和允许收录的项目文件存到项目外。省略 `-w all` 时，[Git 根目录默认保存增量](WORKSPACE-POLICY.md#saving-and-restoring-a-git-delta)，其他目录默认保存会话用过的文件。恢复增量需要匹配的基准提交，尤其在用 `--here` 应用改动前请备份本地修改。
3. 在另一台电脑安装 Capsule，把 `handoff.capsule` 安全传过去，在文件所在目录运行 `cap load ./handoff.capsule --to codex --into ./project-copy`。按提示运行续聊命令。这里的 `-w all` 包含未提交的文件改动，不含 `.git`。

### 其他打开方式与选项

- **不带文件和 Skill。** 用 `cap save 1 -w none -s none -o ../chat.capsule`。对话里仍可能有私密的工具输出。只想把几轮问答交给同事时，参阅[分享指南](WORKFLOW-SHARING.md)。
- **挂载到已有项目。** 只加载可信文件，先用 `cap inspect ./team.capsule` 查看内容。在目标项目中运行 `cap load ./team.capsule --attach . --to pi`，遇到同名文件冲突默认中止。
- **在聊天框打开文件。** 在 `1.3.1-dev.2` 和 `next/1.4` 中输入 `/cap load `，在 DSH 桌面版点「＋ → 文件」或在 Pi 用 `@` 补全选取文件，再加 `--into ./team-copy` 恢复到新目录。

## 分享解决方案

先在项目目录用 `cap sessions` 核对编号。下面只分享第 1 条会话中第一轮问答的文字，去掉项目文件、规则和 Skill。

```sh
cap save 1 --share --turns 1 -w none -s none -o ../lesson.capsule
cap audit ../lesson.capsule
```

即使审计通过，发送前也请人工检查选中的对话里有没有粘贴过的密钥、代码或私人路径。[多轮分享与附带 Skill](WORKFLOW-SHARING.md)

## 跨设备检索

`cap recall --local` 汇总本机 Codex、Claude Code、DSH、Pi 和 Antigravity 的未归档会话。用 `cap history "缓存" --role user` 搜自己说过的话，把结果里的编号代入 `cap history --session SESSION_ID` 查看原文。离线来源的记录可能已过期。

**没有 SSH 时**，在私人目录运行 `cap recall export -o chats.hcapsule`，在 next/1.4 中，默认导出本机原生会话和已入库的 ChatGPT、Gemini 聊天。等网页采集完成后再导出。文件未加密，请安全传到另一台电脑，再运行 `cap recall import chats.hcapsule`。导入的历史可供检索，不会出现在客户端侧栏。

**通过 SSH**，用可信的 SSH 别名替换 `workstation`。运行 `cap recall --host workstation` 同时汇总本机和指定远端。要传输上面保存的 `handoff` 镜像，可运行 `cap push handoff --to workstation`，再从另一台电脑用 `cap pull handoff --from workstation` 拉取。

- **1.3.0** 直接运行 `cap recall` 会尝试连接所有显式配置的 SSH 别名。只查本机请加 `--local`。
- **1.3.1-dev.2 和 next/1.4** 交互运行 `cap recall` 可选机器，`cap recall --list-hosts` 仅列出别名，不发起连接。为 recall、push 或 pull 选定远端后，会按需[准备私有运行时、安装或升级 Capsule 并执行 setup](REGISTRY-PROTOCOL-V1.md#serverless-ssh-transport)，保留远端较新的版本。用 `cap history --status` 查看上次本机汇总时间。

### 办公助手

默认收集、`--harness all` 和 SSH 均不包含办公助手。用 `cap recall --local --harness workbuddy,qwenwork,dumate` 选择本机客户端，或用 `cap recall import chat.json --harness doubao` 导入豆包工作或 CLI 的导出文件。

用 `cap recall export --harness workbuddy -o office.hcapsule` 打包已入库的会话。有多个账号时，指定一个客户端并加 `--profile` 和提示中的短编号。用 `cap recall export --harness gemini,doubao -o selected.hcapsule` 可以一起导出已收录的网页和办公聊天。选择办公助手时请省略 `--index`。[支持的文件及账号选择](OFFICE-RECAP.md)

## 导入网页聊天

在 next/1.4 中用 `cap recall` 选择网页来源，或直接运行 `cap recall import "export.zip"` 导入官方 ZIP。只导出已收录的网页聊天可用 `cap recall export --harness chatgpt,gemini -o web.hcapsule`。

选择 ZIP 来源后，按 O 打开[ChatGPT 数据控制](https://chatgpt.com/#settings/DataControls)或 [Google Takeout](https://takeout.google.com/)，在官网登录并确认导出。Gemini 选择「我的活动 → Gemini 应用」。Cap 只按文件名在本机 Downloads 里建议候选 ZIP，选定后才读取。按 R 刷新，或者直接回车，等下载完成再导入。如果浏览器在 Windows、终端在远端，建议在 Windows 运行 Cap，或把文件安全传到需要检索的机器。

已有解压文件时，在文件所在目录运行命令。

- [ChatGPT](https://help.openai.com/en/articles/7260999-how-do-i-export-my-chatgpt-history-and-data) · `cap recall import conversations.json` 读取当前分支。若有多个带编号的文件，可传入所在目录。
- [Gemini 的 Google Takeout 导出](https://support.google.com/gemini/answer/16920332?hl=en) · `cap recall import MyActivity.json` 只读取能识别的提问。`1.3.1-dev.2` 和 `next/1.4` 还可用 `cap recall import MyActivity.html` 保留可识别的单轮问答。

上述预览版和源码还包含 Chrome 扩展，运行 `cap setup --browser` 查看加载方法。用 `cap recall import chat.capchat` 导入保存的预览文件，或在同一台电脑上用 `cap recall --web` 配对。导入前请核对预览，网页只收录可见文字，可能缺少前文和日期。

### 选择收集范围并自动导入浏览器会话

1. 在有桌面的电脑运行 `cap recall`。用 Tab 勾选，回车即开始。默认 `all` 包括 Codex、Claude Code、Pi、DSH、Antigravity、ChatGPT（网页端）和 Gemini（网页端）。SSH 主机和 ZIP 需要另选。也可以直接运行 `cap recall --harness codex,chatgpt`，或用 `cap recall --harness all` 收集全部。只选网页来源时不会扫描本机客户端。同时选择两者时，终端显示正在扫描的客户端、会话数和耗时。扫描结束并释放历史库后会自动打开浏览器。扫描期间可按 Esc 或 Ctrl+C 取消。只想立即打开网页收集，可运行 `cap recall --harness chatgpt,gemini`。未选中的历史仍可搜索。
2. 选到网页来源后，Cap 在本机后台启动临时接收器，自动打开浏览器。首次请保留引导页，在新标签页的地址栏粘贴扩展管理地址后按回车。按第 2 步提示打开「开发者模式」（Edge 中叫「开发人员模式」）。Chrome 可点「定位文件夹」，把名为 `extension` 的文件夹拖入扩展管理页。使用 Edge、Brave 或拖放失败时，按引导页提示加载扩展文件夹。Edge 中的按钮叫「加载解压缩的扩展」，Chrome 中叫「加载未打包的扩展程序」。安装后自动继续。在浏览器里完成首次网站授权和登录。后续已有权限时无需再确认。默认浏览器不兼容时，在同一台电脑的兼容浏览器打开终端给出的临时链接。
3. 请保持收集页和工作窗口打开，避免最小化。ChatGPT 会优先在工作窗口里打开侧栏链接。如网站要求验证，请在该窗口完成，插件会等待最多三分钟并自动继续。如果已有一个登录正常的 ChatGPT 标签页，也可以展开该页侧栏，在收集页点「使用已打开的 ChatGPT 标签页」。请只留一个 ChatGPT 标签页，收集期间插件会在其中切换会话，结束后保留该页。终端命令结束时网页收集可能仍在进行。接收器仅在本机监听，完成、停止或超时后退出。用 `cap history --status` 查看导入结果。网页可能记录访问，每站最多加载 2,000 个侧栏会话，连续三次读取失败后停止该站。前文不完整的会话单独跳过。插件会在工作窗口自动展开 Gemini 收起的侧栏。切换会话后如果内容一直不稳定，会从侧栏自动重试一次。插件只读取可见正文，可能缺少附件、前文和时间。

重复收集时，Cap 保留每个原始版本。默认检索和年度统计只计算一次同一网站、同一会话中顺序、角色和正文一致的共同前文。20 条消息续聊到 30 条，合计为 30 条。出现正文改写或时间冲突时，分歧之后的内容分开保留。用 `cap history --session SESSION_ID` 查看原始版本。下一次启动网页收集或导入网页历史时会更新旧索引。`.hcapsule` 携带原始版本，在另一台电脑用新版导入会重新合并统计。

发现的会话偏少时，可在收集结果页点「下载侧栏日志」，或运行 `cap recall diagnose-web` 单独检查两个网站的侧栏。单独检查会自动下载 `capsule-sidebar.json`，不会打开聊天、写入历史或更新收集进度。日志仅含版本、浏览器类型、计数、窗口大小、相对耗时、滚动和停止状态，不含正文、标题、网址或账号标识。

结果页可点**保存 .hcapsule**。Cap 会把所选网站已入库的全部记录打成一个未加密的文件，保存在本机导出目录并显示路径。操作入口闲置五分钟后关闭，也可点「完成」立即关闭接收器。需要同时带走原生客户端记录时，用 `cap recall export`。

选择网页来源后，在来源菜单用 **← / →** 切换网页范围，搜索时可按 **F2**，按回车开始。默认「上次收集后」只保存新增或变化的会话，没有完整收集进度的网站首次收集全部可见会话。「近一年」按消息日期筛选。「全部重读」重新打开所有可见会话。范围只影响网页端。使用编号菜单时，在来源编号后加空格和 `since`、`year` 或 `all`。用 `--web-range` 指定的范围在菜单中固定。

运行 `cap recall --harness chatgpt,gemini --web-range year` 只保存近 12 个月内有明确日期的网页消息。范围按本机日历从启动时间往前推一年，只有日期的记录按天筛选。无日期、超出范围的消息单独计数。收集不会删除旧历史，结果页的 `.hcapsule` 仍会打包所选网站的全部本地历史。需要导入完整的官方 ZIP 时，请另用 `cap recall import`。

近一年和全部会话分别记录进度。升级到扩展 0.7.6 后首次重新核对。在近一年或增量模式下，扩展只在临时工作窗口观察网站正常加载的侧栏列表。上次确认保存的会话有完整日期、与活动时间相符的更新标记且这次仍相同时，免打开。否则打开比对消息、角色、顺序和日期，跳过相同内容。更新标记不会用于推断消息日期。浏览器进度只保存时间和摘要。网站可能省略或延迟更新标记，使用 `--web-range all` 可强制重新读取。

对同一会话重新收集时，如果正文和顺序不变，且新日期补全了旧记录、没有时间冲突，默认检索和年度统计只计算日期更完整的一份，原始版本仍可按会话查看。首次收集全部可见会话，完整收集后默认仅保存新增或变化的会话。如果滚动加载时发现断档或达到读取上限，该会话不会自动写入历史，该网站的收集进度也不会更新。可重试或单条预览。工具栏仍可选择近一年、上次收集后或全部会话，或下载明文 `.capchat` 文件。

用 `cap history --status` 查看各网站有日期的消息数和总数。完整时间按 UTC 筛选，仅标注年月日的消息保留原日历日。缺少日期的消息可以搜索，但不计入年度筛选。扩展会检查可见消息的页面标签和对应组件中的时间，不用采集时间或侧栏排序推算。ChatGPT 按消息 ID 和角色匹配发送时间。Gemini 在临时工作页中读取网站正常打开侧栏会话时返回的轮次时间，按会话和轮次 ID 与页面核对，不另发接口请求，不读登录请求。直达页面、缓存会话或网站改版都可能缺日期。缺日期时，结果页会保留五分钟的官方 ZIP 导入入口（上限 256 MiB），选定文件后在本机导入该网站的全部可识别记录。文件较大或稍后导入时，在 `cap recall` 选择对应网站的 ZIP。原始记录单独保留。Gemini 网页和 Takeout 用整轮问答的活动时间归年。JSON 中的 `timeBasis` 为 `activity` 时，无法据此推断回复的精确发送时间。同一网站里仅出现一次且问答正文都完全相同的较长记录，可用导出文件中的记录时间补齐网页会话的日期。默认检索只计一次。短对话、重复问答、单独的提问或时间冲突不会自动匹配。「检查本页」只比较计数，不写入历史。

无桌面、远程和无交互的机器扫描默认只读原生客户端。网页收集请在登录浏览器的电脑执行。独立使用工具栏直连 Chrome 时保留 `cap setup --browser EXTENSION_ID` 和 `cap setup --browser disconnect`，也可以用 `cap recall --web` 做单次配对。

## 操作演示

以下录屏中的部分命令已经变更，操作请以上文示例为准。

[换客户端续聊](assets/demos/demo-hero-relay-compact.svg) · [跨设备同步改动](assets/demos/demo-hot-sync-compact.svg) · [分享审稿经验](assets/demos/demo-mentor-capsule-compact.svg)
