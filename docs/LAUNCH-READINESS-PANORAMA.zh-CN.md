# Agent Go 开源发布验收与操作手册

2026 年 11 月 26 日。Agent Go 把一个已到达保存边界的会话、有效工具历史、技能、项目约定、Git 暂存区和工作目录捕获为不可变镜像。接收方可以在另一台机器、另一款 Harness 中接着修改同一工程。发行门禁已经通过，正式上架须由有权限的负责人执行第四节操作。本文的“0 Token”统计捕获、改写、传递与恢复期间的模型调用。源端工作和恢复后正常对话的推理费用另计。

## 1. 与上次发行验收相比，用户获得了什么

以下以 `10b523a` 为冲刺前基线。产品运行包来自 `0d5ad51`。不同阶段的数据均标注采集范围。新版本的最短日常流程是在已有闭合会话的工程运行 `agent-go save` 和 `agent-go migrate --to codex`，再执行输出的恢复命令。第一次使用还需要安装 Agent Go 以及准备目标宿主。

| 维度 | 冲刺前 | 冲刺后及实测范围 |
|---|---|---|
| 安装步骤 | 源码安装示例包括取得仓库、安装依赖、链接 CLI；旁路捕获 Pi/DSH 还需上游源码。 | 下载归档后，一条 `npm install -g ./agent-go-1.0.0.tgz` 完成 CLI 安装。Pi 扩展与 DSH 插件可以使用包内预构建入口。上游读取器已嵌入，`--runtime` 可用于维护对照。 |
| 日常参数 | 明确指定 harness、session、workspace、store、ref，Pi/DSH 的旁路流程还要指定 runtime。 | `save` 的必填选项为 0；切往另一宿主只需指定目标。按真实项目路径和已闭合会话选择；多个候选可交互选取，脚本可要求唯一候选。默认 Store 与接收者的恢复目录相互独立。 |
| 1 GiB 热更新 | 原演示单次小改 push 13.851 秒，重复 push 约 9.76 秒；这些是单独传输测量。 | 1 GiB 高熵文件、5,000 个源文件、256 轮历史，本机回环 Registry，每台各一次。macOS x64 无改动/小改的 **save + push** 为 **293.04 / 763.26 ms**，Linux x64 为 **211.97 / 498.79 ms**。两台首发分别 90.29 / 87.91 秒。旧演示与新工程的规模、计时区间有差别。 |
| 宿主与编码 | Pi、DSH、Codex 三方共九个方向。十题 90/90 Replay，一题 9/9 Live。 | 新增官方 Claude Code，四方十六方向，十题 160/160 Replay。四个源端、三个可用付费目标，同一题 12/12 Live。已有两台 x64 之间的 36 次跨 OS 异构续写属于原三宿主。 |
| 上游改版 | 精确版本与固定实现作为准入边界。 | Pi v3、DSH v4、Codex rollout 三宿主共 12 个结构变异。6 个兼容扩展保留且有告警，6 个破坏性变化被拒、原 ref 可重新打开。官方 Codex 0.135.0 还恢复了带模拟新版本元数据的会话。新发布的任意宿主版本都需要重新取样。 |
| 运行时与 CPU | 独立源码 CLI 以 Bun 为主。Pi 和 DSH 可用其宿主内的预构建入口。双机原生续写覆盖 x64。 | Node 22.3、24.22.3、Bun 1.4.4 三套隔离环境安装与发现合计 15/15。Linux AArch64 在 QEMU 上执行 CLI；macOS ARM64 检查路径、制品和依赖。DSH 固定宿主自身仍要求 Node ≥24.9，物理 Apple Silicon 首次工具动作尚待取样。 |
| 模板分享 | 动态 HTTP Registry、SSH、离线 .agb、提炼、审计与非空目录挂载均已实现。 | 普通静态 HTTP 即可托管三份带教学对话、技能和工作表的模板。已安装 CLI 完成 3×4 次挂载，24 个 GET，旧原稿字节保留。每个模板均通过公开审计。 |

热路径先核对文件身份、大小、纳秒级时间、权限与策略指纹，再复用已验证的不可变对象。危险时间窗口触发内容复读。接收端已验证的父图用于增量协商；同长度快速改写和强制全读另行检验。上述无改动试验对象载荷 0 B、控制 115 B。小改动追加两轮，控制 1,207 B，11 个新增对象，各机载荷 57,802 / 57,818 B，原 GiB 文件重读 0 B。这是本地回环单次实测，无法据此估算外网 p95。[逐阶段计时与字节](../benchmark/capabilities/warm-trials.json)

## 2. 四方十六方向与首个原生工具

行表示来源，列表示接收者。每格的前一个数是十道工程题经真实宿主、脚本化回环提供方完成的次数。后一个数是付费目标模型在一道 slug 题上的通过次数。工具必须在沙箱中实际执行，最终单测和 Git 暂存/未暂存差分均要通过。涉及真实模型的历史结果保留其原采集版本。

| 来源 / 目标 | Pi 1.5.2 | DSH 0.2.2-rc.3 | Codex CLI 0.135.0 | Claude Code 2.1.332 |
|---|---|---|---|---|
| Pi | 10/10 · 1/1 | 10/10 · 1/1 | 10/10 · 1/1 | 10/10 · 付费未测 |
| DSH | 10/10 · 1/1 | 10/10 · 1/1 | 10/10 · 1/1 | 10/10 · 付费未测 |
| Codex CLI | 10/10 · 1/1 | 10/10 · 1/1 | 10/10 · 1/1 | 10/10 · 付费未测 |
| Claude Code | 10/10 · 1/1 | 10/10 · 1/1 | 10/10 · 1/1 | 10/10 · 付费未测 |

专项包 `0e7ce99` 的 Replay 首批 160/160 个工具合法；较早包 `ebbcfe0` 的付费 12 条路线有 28/28 个首批调用合法，整组实验含源端、原地对照和目标续写，共 117 次外部推理请求，迁移 0 请求。四条付费路线后续合计发生五次可恢复工具错误，最后全部通过任务断言。Claude 源端使用官方本地程序与回环 Messages 服务，付费目标为 Pi、DSH、Codex。十题涉及字符串、金额、路径、权限角色、范围、HTTP、CSV、日期、环境变量与分页。各次重跑使用相同十题，覆盖面计一次。[逐题、进程、请求及工具回执](../benchmark/capabilities/four-harness-coding.json)

**发行候选复跑。** 在当前 npm 候选所对应的实现树上，再跑相同十题和十六个方向。160 条路线逐项核对官方进程、真实下一轮 HTTP、原生工具回执、单测及 Git 状态。首批调用 160/160 合法，迁移和提供方均为 0 次外部请求。每个样本绑定原始请求与原生结果的 SHA-256；检查器将本次的适配器、CLI、原生入口和基准源码与候选逐文件比对。往次同一批题仍保留为独立历史记录。[当前候选逐路回执](../benchmark/capabilities/candidate-replay.json)

**四棒接力。** Claude 在原工程中用原生 Edit 改好核心文件并暂存，Codex 接手修改辅助模块，Pi 增加回归测试，DSH 接手编辑并运行测试。各棒都有工作区副作用和独立保存的镜像。三次换宿主所需要的工程事实来自原生会话、有效消息、Git index 与工作树；每次转移都由确定性代码完成。

**额度中断。** 在官方 Claude CLI 发出新请求时，让回环服务返回 HTTP 429。CLI 以状态 1 退出。产品根据已归档请求、最后一个完成的答复和“该被拒请求未执行工具”的事实恢复待答意图。Codex、Pi 与 DSH 各自接手，看到第一项已完成、第二项待办，并完成修改、测试与再保存。旧式 TodoWrite 与新版 TaskCreate/TaskUpdate 均有原生试验。这个检查点要求可判定的工具执行状态，遇到未知外部副作用仍须由宿主提供额外依据。

发行候选还使用已安装的 CLI 从同一被拒现场重测三种目标。每个数字为一次真实 CLI 进程从启动到迁移返回的墙钟毫秒数；随后另行执行目标工具、验证项目并再次保存。

| 原生任务状态 | Claude → Codex | Claude → Pi | Claude → DSH |
|---|---:|---:|---:|
| TodoWrite | 463.60 ms | 199.53 ms | 227.63 ms |
| TaskCreate / TaskUpdate | 506.81 ms | 221.49 ms | 215.61 ms |

每种任务状态各完成 3 条原生接手路线、6 次后续回环请求，迁移期间提供方调用数均为 0。这些时延来自一个小型本地工作区；不同规模工程的冷启动成本见第一节。

**签名与压缩。** 同构测试对真实官方进程在原地及新根发出的下一次请求做比较。归一已知路径后，九个业务字段相同，metadata 仅设备身份不同。回环服务生成的 thinking 与 signature 在同构路径原样保留；跨宿主保留可读内容并记录签名降级。协议负例包括外来签名、孤立结果、缺少相邻结果，合规样本为 HTTP 200，三个负例均为 400。真实付费 Anthropic 后端的签名认证另有其账户与 provider 要求。真实手动压缩和任务收据具有独立的配对实验。[Claude 源状态与恢复细节](reports/claude-code-migration.md)

## 3. 用户可以交接哪些工作

- **编码与同步。** 镜像同时保留原生记录和确定性投影，异构迁移还会改写内置工具历史。内容寻址、Gear CDC 与显式工作区策略允许区分必要文件、可重建缓存、外部引用和应省略的数据。保留未提交代码与原生工具选择已有多组编码实测。高频写入的进程内状态、任意权限与外部账户仍由接收宿主管理。[架构和迁移矩阵](MIGRATION-MATRIX.md)
- **导师与学生。** 三份官方工作流分别演示测试驱动排错、系统论文评审、安全重构。静态部署为每个 ref 提供描述符和完整 .agb；接收端校验长度、归档 SHA、镜像根及对象图，冲突默认停止，生成新的会话身份。普通静态下载每次读取整包，持续增量发布应使用动态 Registry。在另一组真实导师实验中，应分开统计“目标请求含全部规则”和“第一次写入就遵守全部规则”。[工作流的选择与挂载](WORKFLOW-SHARING.md) · [静态目录规范](STATIC-HUB.md) · [导师逐稿统计](reports/mentor-adherence.md)
- **办公与个人助理。** Pi → DSH 有两条真实 DOCX/XLSX 流程，检查编辑后结构、样式、公式与算值。DSH → Pi 有一条本地服务的授权重绑和提醒幂等试验。手机和 Physical AI 尚无真实设备控制状态接续的证据。[场景验收](reports/office-and-personal.md)

## 4. 负责人发布操作单

以下命令供负责人在确认的公开 GitHub 仓库和授权 npm 账号下执行。五分钟指人工操作，Actions 构建和 Pages 分发另计。项目的两个日常协作仓库可以继续保留各自权限。检查时公共 npm 注册表的非作用域名称 `agent-go` 已有 `0.0.1`，需先确认账号对**现有包**的发布权。若团队无该权限，先选择团队控制的作用域，在源码中更名、复核文档与安装、重新生成包/摘要及对应的最终验收，再使用新名称。用户安装未指定来源的同名包时，npm 会按公共注册表解析。[npm 包元数据](https://registry.npmjs.org/agent-go) · [npm publish](https://docs.npmjs.com/cli/v11/commands/npm-publish/)

1. 在已配置负责人账户的终端，先确认包名、现有版本、当前用户和公开发行仓库。对照维护者列表或团队权限，确认版本 1.0.0 尚可发布。

   ```sh
   npm whoami --registry=https://registry.npmjs.org
   npm owner ls agent-go --registry=https://registry.npmjs.org
   npm view agent-go versions --json --registry=https://registry.npmjs.org
   gh repo view --json nameWithOwner,visibility,url
   git remote get-url origin
   git status --short --branch
   git ls-remote --tags origin refs/tags/v1.0.0
   ```

2. 在公开 GitHub 仓库的 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**。把审核通过的 main 推送至该公开仓库，然后触发已提交的 Pages 工作流。用 Actions 给出的站点地址检查首页及三个模板。带项目路径的 Pages 站点保留该前缀。[GitHub 官方设置说明](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)

   ```sh
   gh workflow run pages.yml --ref main
   gh run list --workflow pages.yml --limit 1
   ```

3. 在干净、已同步并完成验收的公开 main 上，打带注释的版本标签，触发双构建流程。审核草稿发行物，再从该草稿下载准确归档供发布。

   ```sh
   git tag -a v1.0.0 -m 'Agent Go 1.0.0'
   git push origin refs/tags/v1.0.0
   gh run list --workflow release.yml --limit 1
   gh release view v1.0.0
   mkdir -p release-assets
   gh release download v1.0.0 --dir release-assets
   (cd release-assets && shasum -a 256 -c SHA256SUMS)
   ```

4. 确认归档摘要与下节的已验包一致、包名及版本正确，再由有权限的人批准 npm 发布和正式 GitHub Release。若公开名称或包内容变过，需要使用重新签收的摘要。

   ```sh
   npm publish --dry-run ./release-assets/agent-go-1.0.0.tgz
   npm publish ./release-assets/agent-go-1.0.0.tgz --access public --registry=https://registry.npmjs.org
   npm view agent-go@1.0.0 version dist.integrity --registry=https://registry.npmjs.org
   gh release edit v1.0.0 --draft=false
   ```

5. 在另一台机器下载已发布的归档，核对摘要并执行 `npx --yes --package=./agent-go-1.0.0.tgz agent-go doctor`。在官网选择一个模板，复制命令挂到已有工程，核对原稿与恢复入口。若上架后出现问题，先保留已发布版本和错误回执，修复后以新补丁版本完整重跑；需要停止推荐旧版时由 npm 维护者调整 dist-tag 或添加 deprecation 信息。

### 上线后可使用的首发文案

| 渠道 | 标题与正文 |
|---|---|
| Show HN · English | **Show HN: Agent Go – move a working coding session between Claude, Codex, Pi and DSH.** We capture the native log, effective prompt history and Git workspace, then rewrite tool calls for the receiving harness. Ten coding tasks completed on all 16 routes with local scripted providers and real tools. Paid continuations are reported separately. The repo includes the fixtures and a workflow you can attach to your own project. |
| Show HN · 中文备稿 | **Show HN：Agent Go，把做到一半的编码会话换到另一款工具继续。** 保存时一起带走已经讨论过的决定、暂存的改动和工具轨迹。四款宿主的十题十六向逐路有据可查，迁移本身零推理。仓库提供可直接挂入已有项目的模板。 |
| X · English | Hit a coding-agent limit mid-fix? We checkpointed the pending turn in Claude Code after a controlled 429 and resumed it in Codex, Pi and DSH. The staged file and remaining task survived. Agent Go moves the session with zero migration tokens. Demo, evidence and starter workflows in the repo. |
| X · 中文 | Claude 写到一半遇到限流，已经暂存的修改和剩余待办怎么办？我们让同一个 429 现场分别在 Codex、Pi、DSH 中接着做，最后检查真实文件和测试结果。Agent Go 迁移零 Token，附上演示、完整分母和可直接下载的工作流。 |

发送时附负责人实际确认的公开仓库和 Pages 地址。

## 5. 发行包、验证边界与复核顺序

本轮取两个独立的源码目录，从 `0780344` 导出，分别用冻结的锁文件离线安装构建依赖。先移除目录内已有的六个 JS 入口，再用 srt 和固定上游源码生成 CLI、捕获 worker、两个投影器与两个原生插件。两个 lib 目录都与受测版本逐文件相等。各自运行 npm pack 后，两个归档与独立接收者实际安装使用的归档逐字节相等。包内 93 个普通文件的 SHA-256 均与发行树匹配。随附的 macOS 辅助程序参与制品比对，本次双构建针对六个 JS 入口。

| 对象 | 结果 |
|---|---|
| 全回归与类型检查 | `0780344` 正式入口在 srt 中覆盖 46 个测试文件。主组 278 项、三个单独协调器 7 + 2 + 2 项，全套 **289 通过、0 失败、0 跳过，2,500 次断言**。TypeScript 类型检查退出 0。全回归原始日志 SHA-256 为 `39fc89d937455d68b536e488bdbfd1051e68b8b9868e776a58c51c97fde4b35c`。 |
| 公开树隐私 | 384 个 Git 跟踪文件，名称、正文和二进制内容经机器路径、临时目录及项目阻止列表扫描；对项目使用的实验凭据另做 UTF-8 和 UTF-16LE 精确比对，命中 0。 |
| npm 候选归档 | `agent-go-1.0.0.tgz` · SHA-256 `cadd3162c7aa5aaa9db8aa5daaa45b5e7e1f72b7f1fbd43bb5a9d8a24fe30b5d` |
| 已安装 CLI | SHA-256 `dc70714997624e1487abcbf6baacb6c5879554e4daca17e9d09cab2b787b4f81` |
| 能力检查器 | 33 项登记证据，4 个场景，6 个复杂度维度，16 个原生编码方向，历史双 x64 样本 36 次异构续写。候选文件和当前实测的源码均经核验，`sourceDrift=false`。 |
| 干净接收者 | 用安装后的候选重新访问 Python 标准静态服务器，12/12 路保留原稿、实际会话和技能文件，24 个 GET。 |
| 误提升拦截 | 缺少官方 Claude 进程回执、冒用其他二进制、将冷试验改名为热试验、缺少新增对象、把破坏性格式标为兼容、候选运行时文件变更，均有独立负例。 |
| 视觉验收 | Chrome 实测 1440 / 390 / 320 px、深浅主题，双语 README 预览及官网。44 份截图指纹，两个新增实录共 14 个不同场景，最小实测文字对比度 7.17:1。 |

复核时先运行 `bun run check` 与 `bun benchmark/capabilities/check.ts`。需要跑真实宿主回归时，安装冻结依赖并准备固定的 Pi/DSH 运行时、Node 24，设置 `AGENT_GO_PI_RUNTIME`、`AGENT_GO_DSH_RUNTIME`、`AGENT_GO_NODE24`，再运行 `bun run test`。能力检查器会读取历史 Git 对象，需使用带完整历史的维护者 checkout。日常用户从归档运行 CLI 不用准备这些测试依赖。[候选制品及挂载回执](../benchmark/capabilities/sprint-package.json) · [各项能力与证据入口](MIGRATION-MATRIX.md)

试用优先选择能直接观察文件效果的任务。第一批可以让开发者在另一宿主接手一个已暂存修改的项目，也可以让论文作者把评审模板挂入现有文稿。分别记录首次请求中的历史和技能、第一次原生工具行为、最终产物及原有文件是否完好。真实硬件扩展优先补 Apple Silicon，模型侧优先补 Claude 付费目标和更多独立维护任务。公开 npm、GitHub 标签与 Pages 上线由负责人控制。
