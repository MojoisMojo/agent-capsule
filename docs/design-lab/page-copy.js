// Shared by the offline gallery and Markdown drafts.
globalThis.capsuleDesign = {
  concepts: [
    {
      id: "a",
      dir: "style-a-device-stage",
      en: "Device stage",
      zh: "双窗口舞台",
      titles: {
        en: [
          "Pick up your AI conversation in another app.",
          "Hit a limit? Keep going in another window.",
          "Find the conversation from inside your chat.",
          "Give a teammate the way you review.",
        ],
        zh: [
          "换个 AI，接着刚才的工作。",
          "聊到一半被限流？换个窗口接着改。",
          "不用找项目目录，在聊天框里喊一声。",
          "把磨合好的审稿习惯交给队友。",
        ],
      },
    },
    {
      id: "b",
      dir: "style-b-editorial-minimal",
      en: "Editorial minimal",
      zh: "极简特写",
      titles: {
        en: [
          "New window. Same conversation.",
          "The limit can wait. Your paper can’t.",
          "One chat command finds the thread.",
          "Share the judgment behind the edits.",
        ],
        zh: [
          "换个窗口，思路不断。",
          "额度用完，论文还得改。",
          "在聊天框里找，从断点接着写。",
          "值得传给队友的，是修改背后的判断。",
        ],
      },
    },
    {
      id: "c",
      dir: "style-c-tactile-capsule",
      en: "Capsule pass",
      zh: "胶囊通行证",
      titles: {
        en: [
          "Pack your working session into a Capsule.",
          "Take your half-finished draft with you.",
          "Bring yesterday’s conversation into this window.",
          "Send your review routine in a single file.",
        ],
        zh: [
          "把正在干活的 Agent，装进胶囊带走。",
          "带上改了一半的稿，换个模型往下写。",
          "把昨天的对话，接到眼前这个窗口。",
          "一份小文件，交接一套审稿习惯。",
        ],
      },
    },
  ],
  scenes: ["hero", "relay", "recent", "share"],
  en: {
    descriptions: [
      "Move between Codex, Claude Code, DeepSeek Harness and Pi with the conversation, project files and instructions you worked out together.",
      "Your abstract is halfway done in Codex. Bring the session into DeepSeek Harness and ask it to edit the introduction with the same rule.",
      "In DeepSeek Harness or Pi, type /cap to see recent conversations, then /cap grab 1 to take one over. In Codex, ask $cap to send your current conversation to another app.",
      "Ask $cap to keep the examples and review rules you want to teach. Send the audited paper-reviewer.capsule file to a teammate, who can open their paper project and run /cap grab with the file path.",
    ],
    alt: [
      "Codex and DeepSeek Harness continue one paper conversation.",
      "The same main.tex and editing rule move to a new chat.",
      "A recent conversation is selected with /cap grab 1.",
      "A teammate uses a shared review routine on student.tex.",
    ],
    quick: "Start in your chat",
    start:
      "In DeepSeek Harness Desktop, open the plugin manager and add the local agent-capsule package (.tgz) to the desktop profile. Once Capsule is loaded, type the following in chat.",
    steps: ["/cap setup", "/cap", "/cap grab 1"],
    after:
      "Setup installs the Codex and Claude skills for your account. Call $capsule or $cap in Codex and /cap in Claude Code. Pi users can install the same package as a Pi extension. In DeepSeek Harness or Pi, /cap export paper-reviewer.capsule saves an audited share copy on your desktop.",
    more: "CLI, verification and technical reports",
    extra:
      "Use cap pack and cap open --to dsh from a terminal if you prefer. Migration uses zero model tokens. See the measured routes and the implementation reports for the tested conditions.",
    matrix: "Capability matrix",
    dialects: "Tool translation",
    policy: "Workspace policies",
    note: "Design preview with a fictional paper project. App chrome, dialogue and sample counts are illustrative.",
  },
  zh: {
    descriptions: [
      "在 Codex、Claude Code、DeepSeek Harness 和 Pi 之间接力，把上下文、改到一半的文件和反复纠正过的习惯一起带走。",
      "摘要在 Codex 改到一半，额度用完了。在 DeepSeek Harness 接过这段会话，说句“引言也按刚才那条规则改”，就能往下写。",
      "在 DeepSeek Harness 或 Pi 输入 /cap 查看最近的会话，输入 /cap grab 1 接管选中的项目。在 Codex 里也可以喊 $cap 把当前对话交给另一个工具。",
      "让 $cap 留下值得教给队友的示范和审稿约定，把经过审计的 paper-reviewer.capsule 发过去。队友打开自己的论文项目，在 /cap grab 后填上文件路径，就能拿自己的稿件继续练。",
    ],
    alt: [
      "Codex 与 DeepSeek Harness 接力修改同一篇论文。",
      "main.tex 和编辑约定随对话切换到另一个窗口。",
      "用 /cap grab 1 选择并接管最近的论文会话。",
      "队友用分享来的工作流审阅 student.tex。",
    ],
    quick: "从聊天框开始",
    start:
      "打开 DeepSeek Harness Desktop 的插件管理页，将本地 agent-capsule 安装包（.tgz）添加到 desktop 配置。插件加载后，在聊天框依次输入下面三行。",
    steps: ["/cap setup", "/cap", "/cap grab 1"],
    after:
      "setup 会为当前账户安装 Codex 和 Claude 技能。Codex 里喊 $capsule 或 $cap，Claude Code 里输入 /cap 即可。Pi 可安装同一个扩展包。在 DeepSeek Harness 或 Pi 输入 /cap export paper-reviewer.capsule，即可将通过审计的分享副本保存到桌面。",
    more: "命令行、验证结果与技术报告",
    extra:
      "使用终端时可运行 cap pack 和 cap open --to dsh。迁移本身消耗 0 个模型 Token。实测覆盖的宿主、数据规模和边界见能力矩阵与专项报告。",
    matrix: "能力矩阵",
    dialects: "工具转换",
    policy: "工作区策略",
    note: "设计预览使用虚构论文项目。窗口、对话和轮次数供场景演示。",
  },
};
