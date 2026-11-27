(() => {
  const data = globalThis.capsuleDesign;
  const current = new URLSearchParams(location.search);
  let lang = current.get("lang") === "en" ? "en" : "zh";
  let scene = data.scenes.includes(current.get("scene"))
    ? current.get("scene")
    : "hero";
  let style =
    data.concepts.find((item) => item.id === current.get("style")) ||
    data.concepts[0];
  const el = (id) => document.getElementById(id);
  const bi = (en, zh) => (lang === "en" ? en : zh);
  const sceneNames = () =>
    lang === "en"
      ? ["Hero", "Switch apps", "Find a chat", "Share a workflow"]
      : ["首屏", "换个工具", "找回对话", "分享经验"];
  const image = (concept, view) =>
    concept.dir + "/" + view + "-" + lang + ".webp";
  const draft = (concept) =>
    concept.dir + "/" + (lang === "en" ? "README.md" : "README.zh-CN.md");
  const previewLink = (concept, view) =>
    "scene.html?style=" + concept.id + "&scene=" + view + "&lang=" + lang;
  const button = (field, value, active, text) =>
    '<button type="button" data-' +
    field +
    '="' +
    value +
    '" aria-pressed="' +
    active +
    '">' +
    text +
    "</button>";
  function render() {
    const text = data[lang];
    document.documentElement.lang = lang === "en" ? "en" : "zh-CN";
    el("gallery-title").textContent = bi(
      "Choose a look for Capsule.",
      "为 Capsule 选个风格。",
    );
    el("intro").textContent = bi(
      "Compare the same conversation in three designs. Open an image at full size, or read a complete draft below.",
      "切换场景，横向对比同一段对话。点击图片查看原图，或往下读一版完整草案。",
    );
    el("scenes").setAttribute(
      "aria-label",
      bi("Compare scenarios", "对比场景"),
    );
    el("concepts").setAttribute(
      "aria-label",
      bi("Select README design", "选择 README 方案"),
    );
    el("preview-label").textContent = bi("README preview", "README 全文预览");
    el("scenes").innerHTML = data.scenes
      .map((v, i) => button("scene", v, v === scene, sceneNames()[i]))
      .join("");
    document
      .querySelectorAll("[data-lang]")
      .forEach((node) =>
        node.setAttribute("aria-pressed", String(node.dataset.lang === lang)),
      );
    el("compare").innerHTML = data.concepts
      .map(
        (concept) =>
          '<figure><div class="card-top"><span class="name">' +
          concept.id.toUpperCase() +
          " · " +
          concept[lang] +
          '</span><button class="action" data-read="' +
          concept.id +
          '">' +
          bi("Read draft ↓", "阅读草案 ↓") +
          '</button></div><a href="' +
          image(concept, scene) +
          '" target="_blank" rel="noopener"><img width="2240" height="1220" alt="' +
          concept[lang] +
          " · " +
          text.alt[data.scenes.indexOf(scene)] +
          '" src="' +
          image(concept, scene) +
          '"></a></figure>',
      )
      .join("");
    el("concepts").innerHTML = data.concepts
      .map((concept) =>
        button(
          "concept",
          concept.id,
          concept === style,
          concept.id.toUpperCase(),
        ),
      )
      .join("");
    const sections = data.scenes.map(
      (v, i) =>
        '<section class="story"><h2>' +
        style.titles[lang][i] +
        "</h2><p>" +
        text.descriptions[i] +
        '</p><a href="' +
        image(style, v) +
        '" target="_blank" rel="noopener"><img width="2240" height="1220" alt="' +
        text.alt[i] +
        '" src="' +
        image(style, v) +
        '" loading="lazy"></a></section>',
    );
    el("article").innerHTML =
      sections.join("") +
      '<section class="quick"><h2>' +
      text.quick +
      "</h2><p>" +
      text.start +
      "</p><pre>" +
      text.steps.join("\n") +
      "</pre><p>" +
      text.after +
      "</p><details><summary>" +
      text.more +
      "</summary><p>" +
      text.extra +
      '</p><a href="../MIGRATION-MATRIX.md">' +
      text.matrix +
      '</a><a href="../BUILTIN-TOOL-DIALECTS.md">' +
      text.dialects +
      '</a><a href="../WORKSPACE-POLICY.md">' +
      text.policy +
      '</a></details><div class="note-links"><a href="' +
      draft(style) +
      '">' +
      bi("Markdown draft", "Markdown 草案") +
      '</a><a href="' +
      previewLink(style, scene) +
      '">' +
      bi("Scene HTML", "场景 HTML") +
      "</a></div></section>";
    el("note").textContent = text.note;
  }
  function permalink() {
    const clean = new URL(location.href);
    clean.search = new URLSearchParams({
      lang,
      scene,
      style: style.id,
    }).toString();
    // file:// history rewrites are restricted in some browsers. All controls
    // remain usable there without a server.
    try {
      history.replaceState(null, "", clean.href);
    } catch {
      /* local file policy */
    }
  }
  document.addEventListener("click", (event) => {
    const b = event.target.closest("button");
    if (!b) return;
    if (b.dataset.lang) lang = b.dataset.lang;
    if (b.dataset.scene) scene = b.dataset.scene;
    if (b.dataset.concept || b.dataset.read)
      style = data.concepts.find(
        (s) => s.id === (b.dataset.concept || b.dataset.read),
      );
    const key = Object.keys(b.dataset)[0],
      val = b.dataset[key];
    render();
    permalink();
    if (key === "read") {
      el("readme").scrollIntoView({ block: "start" });
      el("concepts")
        .querySelector('[aria-pressed="true"]')
        .focus({ preventScroll: true });
    } else
      document
        .querySelector("[data-" + key + '="' + val + '"]')
        ?.focus({ preventScroll: true });
  });
  render();
})();
