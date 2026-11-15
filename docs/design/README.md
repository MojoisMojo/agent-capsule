# Agent Go 产品概念

Agent Go 围绕会话态 Agent 的保存、迁移、继续工作与派生组织界面。概念页面使用合成的论文审阅会话，通过浏览器内状态演示这些交互。已实现的 CLI 入口和使用方法见项目 README。

[打开概念页面](index.html) · [英文项目说明](../../README.md) · [中文项目说明](../../README.zh-CN.md)

## 界面与操作

会话库以工作流为主要条目，展示当前 Harness、检查点和设备。检查点详情集中展示历史、约定、记忆及工作区，用户可以打开会话或选择迁移。

迁移流程从已落盘的完整轮次开始。用户选择目标设备和 Pi 或 DeepSeek Harness，加载后进入目标设备上的会话。恢复状态及文件信息出现在对话附近，使用户能确认接续位置。

派生流程在检查点详情中提供分支名称和创建操作。新分支获得独立会话身份，历史检查点继续保留在会话库中。

页面内可操作会话库、迁移、分支入口，切换目标 Harness，演示保存与加载检查点，并创建命名分支。输入与交互状态保存在当前页面。

## 设计系统

主色为暖白 `#f5f4ee`，正文为石墨色 `#20251f`，森林绿 `#286344` 用于主操作和已就绪状态。中性色承载会话内容，Harness、路径及检查点等信息使用一致的层级。

Instrument Sans 用于界面与标题，IBM Plex Mono 用于路径和检查点等技术信息。屏幕里的内容由 HTML 渲染，便于检查文字、替换内容及继续实现。

设备采用当代笔记本与手机的正面比例，表现屏幕边框、相机、金属机身、铰链、手机侧键和底部手势区域。产品图采用原生 HTML/CSS 构图。

## 产品图

英文与中文总览可用于项目 README。独立界面分别展示会话库、手机继续工作、迁移流程及派生详情。

- [英文总览](../assets/agent-go-hero.png)
- [中文总览](../assets/agent-go-hero-zh.png)
- [笔记本会话库](../assets/agent-go-library.png)
- [手机继续工作](../assets/agent-go-phone.png)
- [保存与迁移流程](../assets/agent-go-transfer.png)
- [派生会话](../assets/agent-go-fork.png)

页面支持通过查询参数选择画面。`?scene=hero`、`?scene=library`、`?scene=phone`、`?scene=transfer` 和 `?scene=branch` 分别对应以上界面，追加 `&lang=zh` 可切换中文内容。

## 设计参考

DSH Go 的 README 使用真实设备外观承载可读的会话界面，并通过连续手机画面解释设备切换。Agent Go 采用独立的颜色、排版、界面和设备构图，围绕检查点及跨 Harness 迁移组织内容。[DSH Go README](https://github.com/ccch1mneyyy/dsh-go/blob/1c465301caae9b9c786d4a1fbd7b3e40878a0f63/README.md)
