(() => {
  const { concepts, scenes, ...translations } = globalThis.capsuleDesign;
  const query = new URLSearchParams(location.search);
  let lang = query.get("lang") === "en" ? "en" : "zh";
  let scene = scenes.includes(query.get("scene")) ? query.get("scene") : "bbq";
  let style = concepts.find(c => c.id === query.get("style")) || concepts[0];
  let largeStyle, largeScene;

  const $ = id => document.getElementById(id);
  const box = $("lightbox");
  const file = (c, s) => c.dir + "/" + s + "-" + lang + ".webp";
  const esc = str => str.replace(/[&<>"']/g, c => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;",
  })[c]);
  const inline = str => esc(str).replace(/`([^`]+)`/g, "<code>$1</code>").replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
  const choice = (key, value, text, checked) =>
    `<button data-${key}="${value}" type="button" aria-pressed="${checked}">${esc(text)}</button>`;
  const view = () => translations[lang];
  function artwork(concept, s) {
    const title = view().enlarge + " · " + concept[lang] + " · " + view().sceneNames[scenes.indexOf(s)];
    return `<button type="button" class="art-link" data-zoom="${concept.id}" data-frame="${s}" aria-label="${esc(title)}"><img src="${file(concept, s)}" alt="${esc(view().alt[scenes.indexOf(s)])}"></button>`;
  }
  function draw() {
    const c = view();
    document.documentElement.lang = lang === "zh" ? "zh-CN" : "en";
    document.title = lang === "en" ? "Capsule · Story gallery" : "Capsule · 实验室漫画";
    $("lab-name").textContent = lang === "en" ? "Story studio" : "漫画工作室";
    $("gallery-title").textContent = c.galleryTitle;
    $("intro").textContent = c.intro;
    $("compare-label").textContent = c.compare;
    $("preview-label").textContent = c.preview;
    $("scenes").setAttribute("aria-label", c.compare);
    $("concepts").setAttribute("aria-label", c.versions);
    for (const b of document.querySelectorAll("[data-lang]")) b.setAttribute("aria-pressed", b.dataset.lang === lang);
    $("scenes").innerHTML = scenes.map((s,i) => choice("scene", s, c.sceneNames[i], scene === s)).join("");
    $("concepts").innerHTML = concepts.map(s => choice("concept", s.id, s.id.toUpperCase() + " · " + s[lang], s === style)).join("");
    $("compare").innerHTML = concepts.map(s =>
      `<figure class="${s.id}">${artwork(s,scene)}<figcaption><h3><span class="version">${s.id.toUpperCase()}</span>${esc(s[lang])}</h3><button type="button" class="read" data-read="${s.id}">${esc(c.read)} <span aria-hidden="true">↘</span></button></figcaption></figure>`
    ).join("");
    $("article").innerHTML = scenes.map((s,i) =>
      `<section class="story"><h2>${esc(c.titles[i])}</h2><p>${esc(c.descriptions[i])}</p>${artwork(style,s)}</section>`
    ).join("") + `<section class="quick"><h2>${esc(c.quick)}</h2><ol>${c.steps.map(t => "<li>" + inline(t) + "</li>").join("")}</ol><details><summary>${esc(c.more)}</summary><pre><code>${c.cli.map(esc).join("\n")}</code></pre><p>${esc(c.mechanism)}</p><p>${esc(c.perf)}</p><p class="links"><a href="../../benchmark/capabilities/warm-trials.json">${esc(c.receipt)}</a><a href="../MIGRATION-MATRIX.md">${esc(c.matrix)}</a></p></details></section>`;
    $("markdown").textContent = c.source + " ↗";
    $("markdown").href = style.dir + "/" + (lang === "en" ? "README.md" : "README.zh-CN.md");
    $("note").textContent = c.note;
  }
  function syncUrl() {
    const url = new URL(location.href);
    url.search = new URLSearchParams({lang,scene,style:style.id});
    try { history.replaceState(null,"",url); } catch { /* file viewers may block path updates */ }
  }
  function drawZoom() {
    const c = view(), n = scenes.indexOf(largeScene);
    $("light-title").textContent = largeStyle.id.toUpperCase() + " · " + largeStyle[lang] + " / " + c.sceneNames[n];
    $("large-image").src = file(largeStyle,largeScene);
    $("large-image").alt = c.alt[n];
    $("light-close").textContent = c.close + " ×";
    $("light-prev").textContent = "← " + c.previous;
    $("light-next").textContent = c.next + " →";
    $("scene-count").textContent = (n+1) + " / " + scenes.length;
    $("zoom-scale").textContent = box.classList.contains("pixel") ? c.fit : c.actual;
    $("zoom-scale").setAttribute("aria-pressed", box.classList.contains("pixel"));
    const canvas = box.querySelector(".light-canvas");
    canvas.scrollTo(0,0);
  }
  function advance(step) {
    largeScene = scenes[(scenes.indexOf(largeScene) + step + scenes.length) % scenes.length];
    drawZoom();
  }
  document.addEventListener("click", e => {
    const b = e.target.closest("button");
    if (!b) return;
    if (b.dataset.zoom) {
      largeStyle = concepts.find(c => c.id === b.dataset.zoom);
      largeScene = b.dataset.frame;
      box.classList.remove("pixel");
      drawZoom(); box.showModal(); $("light-close").focus(); return;
    }
    if (b.id === "light-close") { box.close();return; }
    if (b.id === "zoom-scale") { box.classList.toggle("pixel"); drawZoom(); return; }
    if (b.id === "light-next" || b.id === "light-prev") { advance(b.id === "light-next" ? 1 : -1);return; }
    const key = ["lang","scene","read","concept"].find(k => b.dataset[k]);
    if (!key) return;
    const value = b.dataset[key];
    if (key === "lang") lang = value;
    else if (key === "scene") scene = value;
    else style = concepts.find(s => s.id === value);
    draw(); syncUrl();
    const target = key === "read" ? document.querySelector("[data-concept='"+style.id+"']") : document.querySelector("[data-"+key+"='"+value+"']");
    target.focus({preventScroll:true});
    if (key === "read") $("readme").scrollIntoView({block:"start"});
  });
  box.addEventListener("keydown", e => {
    if (e.key === "ArrowLeft" || e.key === "ArrowRight") {
      const canvas = box.querySelector(".light-canvas");
      if (box.classList.contains("pixel") && document.activeElement === canvas) return;
      e.preventDefault(); advance(e.key === "ArrowLeft" ? -1 : 1);
    }
  });
  draw();
})();
