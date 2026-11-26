# Capsule（`agent-capsule`）开源发布验收与操作手册

2026 年 11 月 26 日。产品品牌、CLI、可移植归档格式、宿主插件与静态模板中心已完成向 **Capsule**（包名 **`agent-capsule`**，核心命题 *"Skills are written; Capsules are lived"* / *"Skill 靠手写，Capsule 靠实战沉淀"*）的正式升级，并在物理 **Apple Silicon（`macOS arm64`）** 实机上完成全套 `srt` 沙箱回归与端到端能力矩阵闭环。本文汇总品牌映射、纯矢量视觉验收、物理 `darwin-arm64` 实测数据、可复现发行包指纹及五分钟发布命令。文中“0 Token”统计捕获、方言改写、增量传输与恢复阶段的模型调用次数。

---

## 1. 品牌与协议完整映射（无损向后兼容）

本次升级将面向用户的全部主入口统一至 **Capsule**，同时在二进制入口、CLI 动词、归档魔数、目录环境变量、策略文件、宿主斜杠命令和传输协议层完整保留旧版静默兼容：

| 层次 | Capsule 主标准（推荐） | 静默向后兼容别名 | 说明 |
|---|---|---|---|
| npm 包名 | `agent-capsule` | — | 避开公共 npm 已占用的 `agent-go@0.0.1`，支持 `npm i -g agent-capsule` / `npx agent-capsule` |
| CLI 二进制入口 | `capsule`、`cap` | `agent-go`、`agenti` | 四个入口指向同一确定性 CLI（`lib/cli.js`） |
| 捕获与直出归档 | `cap pack`、`cap pack -o work.capsule` | `save`、`bundle create` | `pack` 支持一步捕获当前工程会话并直接导出 `.capsule` 单文件 |
| 打开与挂载 | `cap open <ref\|file.capsule\|url>` | `load`、`bundle unbundle` + `load` / `hub attach` | 自动识别本地 Store 引用、`.capsule` / `.agb` 归档及静态 Hub URL 并完成校验与挂载 |
| 跨宿主紧急切换 | `cap eject --to <harness>` | `migrate --to <harness>` | 面向 429 限流、合盖换机等场景的一步交接语义，0 迁移 Token |
| 实战提炼归档 | `cap distill -o mentor.capsule` | `distill` + `bundle create` | 物理剪除废分支与敏感输出并直接写出经 `audit-share` 审计的 `.capsule` |
| 可移植归档格式 | `.capsule`（8 字节魔数 `CAPSULE1`：`43 41 50 53 55 4c 45 31`） | `.agb`（`AGB1\r\n\x1a\n`） | `unbundle`、`open`、`inspect`、`audit-share` 双魔数自动识别与完整闭包校验 |
| 默认主目录与 Store | `${CAPSULE_HOME:-~/.capsule}/store`、`CAPSULE_STORE` | `~/.agent-go/store`、`AGENT_GO_HOME`、`AGENT_GO_STORE` | 若 `~/.capsule` 尚未创建且存在 `~/.agent-go/store`，自动无感读取既有本地 Store |
| 忽略与工作区策略 | `.capsuleignore`、`.capsule-policy.json`、`.capsule-services.json` | `.agentgoignore`、`.agentgo-policy.json`、`.agentgo-services.json` | 优先解析 `.capsule*`，缺省时自动回退 `.agentgo*` |
| 宿主原生斜杠命令 | `/capsule`、`/cap`（Pi 扩展与 DSH 插件） | `/go` | `agent-capsule/pi` 与 `agent-capsule/dsh` 同时注册三个命令 |
| Registry 与 SSH 协议 | `CAPSULE_REGISTRY_TOKEN`、`X-Capsule-Object-Size`、`/.well-known/capsule-capabilities`、`capsule transport-stdio` | `AGENT_GO_REGISTRY_TOKEN`、`X-Agent-Go-Object-Size`、`/.well-known/agent-go-capabilities`、`agent-go transport-stdio` | 新旧客户端与服务端双向互通 |
| 官方 Hub 样板包 | `tdd-bug-hunter.capsule`、`systems-paper-reviewer.capsule`、`safe-refactor-architect.capsule` | 旧版 `.agb` 历史引用 | 位于 `docs/product/hub/`，全部通过公开分享审计（0 命中） |

保留原有的全部子命令：`save`、`load`、`fork`、`sync`、`migrate`、`distill`、`inspect`、`diff`、`audit-share`、`push`、`pull`、`clone`、`serve`、`sessions`、`doctor`、`plan`、`rebuild`、`hub`、`bundle`、`store`。

---

## 2. 纯手工几何矢量视觉体系与页面质检

全部品牌图形、概念架构图与动画终端演示均为纯手工几何 SVG（显式 `viewBox`、深浅双主题自适应 CSS、零栅格位图嵌入、零外部脚本依赖），并在无头 Chrome 中完成多视口渲染与 DOM 碰撞检测：

| 资产路径 | 角色与表达内容 | 质检结果 |
|---|---|---|
| `docs/assets/logo-mark.svg` | Capsule 几何徽标（靛青磨砂保护舱 + 翡翠几何状态核心），适配 `72×72` 标题与 `24×24` 站点图标 | 明暗双主题清晰锐利，0 裁剪 |
| `docs/assets/diagrams/capsule-hero-concept.svg` | 顶栏三区核心图：源端 Harness 现场（429 / 合盖 / 协作）→ `my-work.capsule` 四维状态舱 → 四款目标宿主与三条直达航线 | `1440px` / `390px` 文本包围盒碰撞 `0`、内框溢出 `0` |
| `docs/assets/diagrams/skill-vs-capsule.svg` | 品类对照图：`SKILL.md = Dockerfile`（手写静态规则）vs `WORKFLOW.capsule = docker commit`（实战沉淀的活体轨迹与工作表） | `1440px` / `390px` 碰撞 `0`、溢出 `0` |
| `docs/assets/diagrams/benchmark-highlights.svg` | 四项实机指标面板：`160/160` 十六向原生编码、`16/16` 物理 `darwin-arm64`、`12.95 ms / 159.91 ms` 1 GiB 热缓存、`0` 迁移 Token | `1440px` / `390px` 碰撞 `0`、溢出 `0` |
| `docs/assets/diagrams/architecture-overview.svg` | 四层内容寻址与方言投影架构图（含 `.capsule` / Registry / Static Hub 分发面） | `1440px` / `390px` 碰撞 `0`、溢出 `0` |
| `docs/assets/demos/demo-hero-relay{,-compact}.svg` | Apple Silicon 实录动画 1：Claude Code 遭遇 429 → `cap eject --to codex` → `cap open` 四棒接力 | 源回执 `capsule-recordings.json` 校验通过，0 模型调用 |
| `docs/assets/demos/demo-hot-sync{,-compact}.svg` | Apple Silicon 实录动画 2：1 GiB + 5,000 文件 + 256 轮工程热同步（毫秒级 `cap pack` + `cap push`） | 源回执绑定，桌面与手机 `-compact` 双版齐全 |
| `docs/assets/demos/demo-mentor-capsule{,-compact}.svg` | Apple Silicon 实录动画 3：`cap distill` + `audit-share` 提炼导师胶囊，学生 `cap open --attach` 安全挂载 | 源回执绑定，原稿零覆盖 |
| `README.md`、`README.zh-CN.md`、`docs/product/index.html` | 中英双语六段式旗舰首页与交互式 **Capsule Hub** 落地页（三段演示切换、一键复制 `cap open` 卡片、4×4 兼容矩阵） | `1440px` / `768px` / `390px` / `320px` 横向溢出 `0`；最小文字对比度深色 **9.83:1**、浅色 **7.16:1**（均 ≥ 7:1）；全部文档命令通过真实 CLI 语法与离线沙箱 quickstart 执行校验 |

---

## 3. 物理 `macOS arm64`（Apple Silicon）实机闭环与全量回归数据

本轮在真实 Apple Silicon 物理主机（`darwin`、`uname -m = arm64`、`sysctl.proc_translated = 0`，非 Rosetta 转译）上，全部不可信与宿主工作负载均运行于 `srt 0.0.83`（macOS Seatbelt）沙箱内，产出的脱敏机器回执保存在 [`benchmark/capabilities/darwin-arm64.json`](../benchmark/capabilities/darwin-arm64.json)，能力矩阵已晋升 `macOS arm64` 与 `x64 ↔ arm64` 跨架构互通单元（[`docs/MIGRATION-MATRIX.md`](MIGRATION-MATRIX.md)）：

| 验证维度 | 物理 `darwin-arm64` 实测结果 |
|---|---|
| 原生 Mach-O `arm64` 运行时与宿主 | `Node v22.23.5`（`arm64`）、`Node v24.22.3`（`arm64`）、`Bun 1.4.4`（`arm64`）、`Codex CLI 0.135.0`（`arm64`）、`Claude Code 2.1.332`（`arm64`）、`@libsql/darwin-arm64 0.5.29`（`arm64`）、`workspace-stat-darwin`（`universal-arm64`）全部经二进制架构校验与 SHA-256 绑定 |
| 三运行时免源码隔离安装 | 从干净构建的 `agent-capsule-1.0.0.tgz` 安装至隔离的 Node 22、Node 24 与 Bun 环境，删除源码目录与原 `.tgz` 且沙箱禁止读取仓库目录：`cap doctor` 四宿主发现、`CAPSULE1` 打包、旧版 `.agb` 解包、`cap eject`（0 模型调用）与 `store fsck` **3/3 全通** |
| 原生插件注册与执行 | Pi 1.5.2 扩展与 DeepSeek Harness 0.2.2-rc.3 插件在 `darwin-arm64` 均成功注册并执行 `/capsule`、`/cap` 与 `/go`（0 命令推理请求） |
| 4×4 原生编码回环续写 | Pi、DSH、Codex CLI、Claude Code 四方十六向在物理 `darwin-arm64` 沙箱内完成 `slug` 实机续写：**16/16 路线通过**，首批原生工具合法率 **16/16**，工具错误 **0**，迁移模型调用 **0**，同构下一轮 HTTP 请求载荷等价，单测及 Git 暂存区（`src/slug/core.mjs`）/ 工作树（`lib/slug/format.mjs`）完全保留 |
| 静态 Capsule Hub 挂载 | 已安装 CLI 通过本地静态 HTTP 服务对 3 份 `.capsule` 样板 × 4 款目标宿主执行 `cap open --attach`：**12/12 通过**，24 个 HTTP GET，接收方原有文稿字节 100% 保留 |
| `x64 ↔ arm64` 跨架构互通 | 读取历史 `x64` 产出的 3 份 `.agb` 样板归档并在 `darwin-arm64` 校验对象图与挂载，Merkle 镜像根与 `x64` 逐位一致；`darwin-arm64` 生成的 `CAPSULE1` 归档经完整 `fsck` 校验通过（0 悬空对象）；`check.ts` 含拒绝 `x64` 主机/二进制或 Rosetta 冒充 `arm64` 的负向单测 |
| 1 GiB 工作区热缓存实测 | 1 GiB 高熵文件 + 5,000 个源文件 + 256 轮会话，本机回环 Registry：冷启动 `save + push` **30,709.06 ms**（11,424 个对象）；**无改动 `save + push` 12.95 ms**（`save` 11.15 ms + `push` 1.80 ms，读取 0 B、传输 0 B）；**追加 2 轮并改文件 `save + push` 159.91 ms**（`save` 144.10 ms + `push` 15.80 ms，1 GiB 资产重读 **0 B**，仅传 10 个新对象共 42,897 B）；同长度快速改写 **83.79 ms** 并完整保留字节 |
| 全量 `srt` 回归与矩阵密封 | 47 个测试文件（主沙箱 283 项 + 三个独立沙箱协调器 7 + 2 + 2 项）：**294 通过、0 失败、0 跳过，2,631 次 `expect()` 断言**；`bun run check` 退出 0；`verify-sandbox.ts` 8 项安全拒绝探针全绿；`benchmark/capabilities/check.ts` 验证 **34 项证据**，`valid: true`、**`sourceDrift: false`** |

---

## 4. 可复现发行包指纹与隐私审计

在两个互不共享状态的干净构建树中移除预构建的六个 JS 入口，于 `srt` 沙箱内从固定源码与锁文件重新构建 `lib/` 全部入口，校验 8 个 `lib/` 制品逐字节一致后分别执行 `npm pack --ignore-scripts`，四次独立打包（含两次沙箱内干净重编译打包与两次外部干净导出打包）得到逐字节相同的归档：

| 制品 | 标识 / 路径 | SHA-256 |
|---|---|---|
| npm 发行归档 | `agent-capsule-1.0.0.tgz` | `a753337c533e766a439ffaa6d260ee34bfa8c2617442a493cad0f870db4b33d4` |
| 统一 CLI 入口 | `lib/cli.js` | `5112280396701b6bf9561fb1fcc41fd3477e1c580febaf933d102b28a225cc6d` |
| Pi 原生扩展入口 | `lib/pi.js` | `3b3c616b8949e073c2b93cd3775d125679f2503a1e670d83fec2cfe59f0d47a3` |
| DSH 原生插件入口 | `lib/dsh.js` | `a6bbbe6db0c6f5fd1abfa722e0a713b8f2cd5d827d4ca276ab9fa8fbf4f10fb3` |
| 物理 `darwin-arm64` 能力回执 | `benchmark/capabilities/darwin-arm64.json` | `12eb1d73b909a9f3574e5aea4c4a028659fac9b834b2a49f4db5f23ce8ff2acb` |
| 官方样板 1 | `docs/product/hub/tdd-bug-hunter.capsule` | `0bacf3e7067c64be1c9740453f17dcd9b667c04f9a12f8d5979bb96d72cf1fd9` |
| 官方样板 2 | `docs/product/hub/systems-paper-reviewer.capsule` | `27c8e9c94ff866669bde1bbb6a1f3072fd10947f1f6b789881cb0da4651d98d3` |
| 官方样板 3 | `docs/product/hub/safe-refactor-architect.capsule` | `6627fd7cdb40b27bf2f751d7f8fbffd7c01428a1522ae7a261e678ca729124e7` |

公开仓库全树经 `bun scripts/check-public-paths.ts --include-untracked` 扫描文件名、文本与二进制载荷（含 UTF-8 与 UTF-16LE 编码的本地用户名、主目录路径、临时目录及主机名），命中数为 **0**。

---

## 5. 五分钟上线发布命令（npm + GitHub Release + GitHub Pages）

以下命令供负责人在授权终端与公开 GitHub 仓库上按序执行：

1. **核对 npm 包名可用性、账号身份与干净工作树**

   ```sh
   npm whoami --registry=https://registry.npmjs.org
   npm view agent-capsule versions --json --registry=https://registry.npmjs.org || true
   gh repo view --json nameWithOwner,visibility,url
   git status --short --branch
   bun run check
   bun benchmark/capabilities/check.ts
   bun scripts/check-public-paths.ts --include-untracked
   ```

2. **启用并发布 Capsule Hub 静态站点（GitHub Pages）**

   在 GitHub 仓库 **Settings → Pages → Build and deployment → Source** 选择 **GitHub Actions**，推送 `main` 后触发 `pages.yml` 工作流（自动在 `srt` 内重建并校验 `docs/product/hub/*.capsule`）：

   ```sh
   git push public main
   gh workflow run pages.yml --ref main
   gh run list --workflow pages.yml --limit 1
   ```

3. **推送 `v1.0.0` 标签触发双干净树可复现构建草稿（GitHub Release）**

   ```sh
   git tag -a v1.0.0 -m 'Capsule (agent-capsule) 1.0.0'
   git push public refs/tags/v1.0.0
   gh run list --workflow release.yml --limit 1
   mkdir -p release-assets
   gh release download v1.0.0 --dir release-assets
   (cd release-assets && shasum -a 256 -c SHA256SUMS)
   ```

4. **核对 `agent-capsule-1.0.0.tgz` 指纹后正式发布至 npm 与 GitHub Release**

   确认 `SHA256SUMS` 与本节记录的 `a753337c533e766a439ffaa6d260ee34bfa8c2617442a493cad0f870db4b33d4` 一致后执行：

   ```sh
   npm publish --dry-run ./release-assets/agent-capsule-1.0.0.tgz
   npm publish ./release-assets/agent-capsule-1.0.0.tgz --access public --registry=https://registry.npmjs.org
   npm view agent-capsule@1.0.0 version bin dist.integrity --registry=https://registry.npmjs.org
   gh release edit v1.0.0 --draft=false
   ```

5. **上线后冒烟核验**

   ```sh
   npx --yes agent-capsule@1.0.0 doctor
   npm install -g agent-capsule@1.0.0
   cap --help
   cap open https://<your-pages-domain>/product/hub/tdd-bug-hunter.capsule --attach ./demo-project
   ```

### 首发宣发备稿

| 渠道 | 标题与正文 |
|---|---|
| Show HN · English | **Show HN: Capsule (`cap`) – `docker commit` for live coding agents across Claude Code, Codex, Pi, and DSH.** Skills are written; Capsules are lived. `cap pack` snapshots a live agent's session log, effective prompt history, skills, and Git staging/worktree into a portable `.capsule` with zero LLM tokens, and `cap eject --to codex` or `cap open` resumes natively in another harness or machine. Verified across 160/160 4-harness coding routes and Apple Silicon (`darwin-arm64`) with 13ms/160ms warm 1 GiB stat-cache sync. |
| Show HN · 中文 | **Show HN：Capsule（`cap`）——面向有状态编码智能体的 `docker commit`。** Skill 靠手写，Capsule 靠实战沉淀。遇到 Claude 429 限流、合盖换机或团队交接时，`cap pack` / `cap eject --to codex` 以零迁移 Token 封存完整会话、工具轨迹、技能与 Git 暂存区，并在另一款 Harness 原生续写。已完成四宿主 160/160 路线与 Apple Silicon 实机闭环。 |
