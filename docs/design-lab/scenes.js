// Self-contained scene artwork. All conversation content is fictional.
(() => {
  const params = new URLSearchParams(location.search);
  const style = ["a", "b", "c"].includes(params.get("style"))
    ? params.get("style")
    : "a";
  const scene = ["hero", "relay", "recent", "share"].includes(
    params.get("scene"),
  )
    ? params.get("scene")
    : "hero";
  const zh = params.get("lang") === "zh";
  const t = (en, cn) => (zh ? cn : en);
  document.documentElement.lang = zh ? "zh-CN" : "en";
  const paper = t("Polish the abstract", "润色论文摘要");
  const instruction = t(
    "Keep the claim narrow. Say exactly what we measured.",
    "结论别写大，只讲实验实际测到的结果。",
  );
  const reply = t(
    "I kept the comparison and removed the claim about all workloads.",
    "保留了实验对比，删掉了对所有负载的泛化。",
  );
  const followup = t(
    "Good. Use the same rule for the introduction.",
    "很好。引言也按刚才这条规则改。",
  );
  const next = t(
    "I’ll start with the claim in paragraph two.",
    "我先从第二段的结论句改起。",
  );
  const icon = (key, size = 18) => {
    const lines = {
      file: '<path d="M5 3h9l5 5v13H5z M14 3v6h5 M8 14h8 M8 17h5"/>',
      folder: '<path d="M3 7h7l2 2h9v11H3z M3 7V5h7l2 2"/>',
      arrow: '<path d="M4 12h15m-6-6 6 6-6 6"/>',
      up: '<path d="M12 19V5m-6 6 6-6 6 6"/>',
      back: '<path d="m14 6-6 6 6 6"/>',
      check: '<path d="m4 12 5 5L20 6"/>',
      search: '<circle cx="10" cy="10" r="6"/><path d="m15 15 5 5"/>',
      plus: '<path d="M12 4v16M4 12h16"/>',
      lock: '<rect x="5" y="10" width="14" height="10" rx="2"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/>',
      capsule:
        '<path d="M5.5 18.5a5.5 5.5 0 0 1 0-8l5-5a5.6 5.6 0 0 1 8 8l-5 5a5.6 5.6 0 0 1-8 0Z M8 8l8 8"/>',
      pane: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9 4v16"/>',
    };
    return (
      '<svg aria-hidden="true" width="' +
      size +
      '" height="' +
      size +
      '" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.65" stroke-linejoin="round" stroke-linecap="round">' +
      lines[key] +
      "</svg>"
    );
  };
  const brand = () =>
    '<span class="brand-mark">' + icon("capsule", 23) + "</span> Capsule";
  const file = (name = "main.tex") =>
    '<span class="file">' + icon("file", 15) + name + "</span>";
  const message = (text, mine = false) =>
    '<div class="msg ' + (mine ? "mine" : "answer") + '">' + text + "</div>";
  const by = (name) => '<div class="by">' + name + "</div>";
  const compose = (text, send = false) =>
    '<div class="compose"><span>' +
    text +
    '</span><i class="' +
    (send ? "send" : "") +
    '">' +
    icon("up", 16) +
    "</i></div>";
  const paperDiff = () =>
    '<div class="diff">' +
    file() +
    "<div><small>−</small> across all workloads</div><div><small>+</small> in our three workloads</div></div>";
  const sidebar = () =>
    '<aside class="rail">' +
    icon("pane") +
    "<label>" +
    t("Workspaces", "工作区") +
    '</label><div class="fold">' +
    icon("folder", 14) +
    ' dune-paper</div><div class="chosen">' +
    paper +
    '</div><div class="muted">' +
    t("Figures & captions", "图表与题注") +
    "</div></aside>";
  function windowBox(app, body, options = {}) {
    return (
      '<section class="window ' +
      (options.dark ? "dark " : "") +
      (options.extra || "") +
      '"><div class="bar"><div class="lights"><i></i><i></i><i></i></div><strong>' +
      app +
      "</strong><span>" +
      icon("pane", 14) +
      '</span></div><div class="inside">' +
      (options.sidebar ? sidebar() : "") +
      '<div class="chat">' +
      body +
      "</div></div></section>"
    );
  }
  const recentList = () =>
    '<div class="recent-list"><div class="list-title">' +
    t("Recent sessions", "最近可接力的会话") +
    "</div>" +
    [
      ["1", "Codex", paper, "dune-paper"],
      ["2", "Claude", t("Fix the retry test", "修复重试测试"), "api-server"],
    ]
      .map(
        ([n, h, task, path]) =>
          '<div class="item"><em>' +
          n +
          "</em><div><b>" +
          task +
          "</b><small>" +
          h +
          " · " +
          path +
          "</small></div></div>",
      )
      .join("") +
    "</div>";
  const transfer = () =>
    '<div class="transfer">' + icon("arrow", 20) + "</div>";
  const heading = (title, side) =>
    '<div class="stage-head"><div>' +
    brand() +
    "</div><span>" +
    side +
    "</span></div><h1>" +
    title +
    "</h1>";
  const h = {
    hero: t("Same conversation. New window.", "换个窗口，接着聊。"),
    relay: t("Pick up at the next paragraph.", "换个工具，从下一段接着改。"),
    recent: t("Find it right in the chat.", "在聊天框里，找回上一段对话。"),
    share: t("Pass on your review routine.", "把磨合好的审稿习惯传下去。"),
  };
  const side = {
    hero: "Codex  /  DeepSeek Harness",
    relay: "dune-paper  /  main.tex",
    recent: "DeepSeek Harness",
    share: "paper-reviewer.capsule",
  };
  const source = () =>
    by("dune-paper") +
    message(instruction, true) +
    message(reply) +
    paperDiff() +
    (scene === "relay"
      ? '<div class="limit">' +
        t("Usage limit reached", "本轮额度已用尽") +
        "</div>"
      : "");
  const received = () =>
    by(paper) +
    message(followup, true) +
    message(next) +
    compose(t("Continue in this project…", "继续在这个项目中对话…"));
  const mentor = () =>
    by(t("Review notes", "审稿约定")) +
    message(
      t(
        "Check the evidence first. Rewrite the prose last.",
        "先核对证据，最后再改措辞。",
      ),
      true,
    ) +
    message(
      t("Saved the two-pass review routine.", "已保留这套两遍审稿顺序。"),
    ) +
    file("paper-reviewer.capsule");
  const student = () =>
    by("student-paper") +
    file("student.tex") +
    message(t("Review my introduction.", "帮我审一下引言。"), true) +
    message(
      t(
        "First pass: which result supports this claim?",
        "第一遍：这句结论由哪组结果支撑？",
      ),
    );
  const sourceWindow = () => windowBox("Codex", source(), { dark: true });
  const destWindow = (rail = false) =>
    windowBox("DeepSeek Harness", received(), { sidebar: rail });
  const titleBar = (name) =>
    '<div class="micro-bar"><b>' +
    name +
    "</b><span>" +
    icon("pane", 15) +
    "</span></div>";
  const uiMini = (app, body, classes = "") =>
    '<div class="mini ' + classes + '">' + titleBar(app) + body + "</div>";
  function sceneA() {
    let body;
    if (scene === "recent") {
      body = windowBox(
        "DeepSeek Harness",
        '<div class="context-title">' +
          t("Bring a conversation here", "把之前的对话接过来") +
          "</div>" +
          message("/cap recent", true) +
          recentList() +
          compose("/cap grab 1", true),
        { sidebar: true, extra: "wide" },
      );
    } else if (scene === "share") {
      body =
        windowBox(t("Mentor · Claude Code", "导师 · Claude Code"), mentor(), {
          dark: true,
        }) +
        transfer() +
        windowBox(
          t("Student · DeepSeek Harness", "学生 · DeepSeek Harness"),
          student(),
        );
    } else {
      body = sourceWindow() + transfer() + destWindow(scene === "hero");
    }
    return (
      '<div class="stage-head"><div>' +
      brand() +
      "</div><span>" +
      side[scene] +
      '</span></div><div class="stage-windows ' +
      scene +
      '">' +
      body +
      "</div>"
    );
  }
  function sceneB() {
    const micro = {
      hero:
        uiMini("Codex", message(instruction, true) + file()) +
        uiMini(
          "DeepSeek Harness",
          message(followup, true) + message(next),
          "accent",
        ),
      relay:
        uiMini(
          "Codex",
          paperDiff() +
            '<div class="limit">' +
            t("Usage limit reached", "本轮额度已用尽") +
            "</div>",
        ) + uiMini("DeepSeek Harness", file() + message(next), "accent"),
      recent: uiMini(
        "DeepSeek Harness",
        recentList() + compose("/cap grab 1", true),
        "accent",
      ),
      share:
        uiMini(
          "Claude Code",
          file("paper-reviewer.capsule") +
            message(
              t("The review starts with evidence.", "审稿从核对证据开始。"),
            ),
        ) +
        uiMini(
          "DeepSeek Harness",
          file("student.tex") +
            message(
              t(
                "Which figure supports the first claim?",
                "哪张图支撑第一句结论？",
              ),
            ),
          "accent",
        ),
    };
    const top = {
      hero: t("New window.", "换个窗口。"),
      relay: t("Rate limit?", "限流了？"),
      recent: t("Right here.", "就在这里。"),
      share: t("Pass it on.", "传给队友。"),
    };
    const bottom = {
      hero: t("Same thread.", "接着聊。"),
      relay: t("Keep writing.", "接着写。"),
      recent: t("In the chat.", "在聊天框。"),
      share: t("Review together.", "一起审稿。"),
    };
    return (
      '<div class="b-head"><div>' +
      brand() +
      "</div><span>" +
      side[scene] +
      '</span></div><div class="editor-layout"><div class="big-type"><h1>' +
      top[scene] +
      "<strong>" +
      bottom[scene] +
      '</strong></h1><div class="under-type">' +
      (scene === "share"
        ? file("paper-reviewer.capsule")
        : scene === "recent"
          ? "<code>/cap recent</code>"
          : file()) +
      '</div></div><div class="crops">' +
      micro[scene] +
      "</div></div>"
    );
  }
  function sceneC() {
    const shared = scene === "share";
    const label = shared ? t("Review routine", "审稿工作流") : paper;
    const title = shared ? "paper-reviewer" : "dune-paper";
    const route = shared
      ? ["Claude Code", "DeepSeek Harness"]
      : ["Codex", "DeepSeek Harness"];
    const left = shared
      ? mentor()
      : scene === "recent"
        ? recentList()
        : by("dune-paper") +
          file() +
          message(instruction, true) +
          (scene === "relay"
            ? '<div class="limit">' +
              t("Usage limit reached", "本轮额度已用尽") +
              "</div>"
            : "");
    const right = shared
      ? student()
      : scene === "recent"
        ? by("dune-paper") + compose("/cap grab 1", true) + message(next)
        : file() + message(followup, true) + message(next);
    const ticket =
      '<div class="pass"><div class="pass-inner"><div class="pass-brand">' +
      brand() +
      '</div><div class="pass-name">' +
      title +
      '<span>.capsule</span></div><div class="pass-title">' +
      label +
      '</div><div class="pass-rule"></div><div class="pass-data"><div><small>' +
      t("Conversation", "对话记忆") +
      "</small><b>14 " +
      t("turns", "轮") +
      "</b></div><div><small>" +
      t("Workspace", "工作区") +
      "</small><b>" +
      (shared ? t("Review rules", "审稿约定") : "main.tex") +
      '</b></div></div><div class="pass-foot"><span>' +
      icon(shared ? "lock" : "file", 15) +
      (shared
        ? t("Audited for sharing", "已通过分享审计")
        : t("Edits included", "保留修改")) +
      "</span><span>0 tokens</span></div></div></div>";
    return (
      heading(h[scene], side[scene]) +
      '<div class="wallet-stage">' +
      uiMini(
        scene === "recent" ? "DeepSeek Harness" : route[0],
        left,
        "source-card",
      ) +
      ticket +
      uiMini(route[1], right, "dest-card") +
      "</div>"
    );
  }
  const art = document.getElementById("art");
  art.className = "style-" + style + " scene-" + scene;
  art.innerHTML =
    style === "a" ? sceneA() : style === "b" ? sceneB() : sceneC();
})();
