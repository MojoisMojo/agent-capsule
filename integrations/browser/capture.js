// Chrome serializes this function into the isolated world of the active tab.
// Keep the URL check here so navigation between clicking and reading fails closed.
export async function captureChat(expected, expand = false, popupId) {
  const current = () => location.origin + location.pathname.replace(/\/$/, "");
  const start = current();
  if (expected && start !== expected) return {error: "page"};
  const chat = location.origin === "https://chatgpt.com";
  const route = chat
    ? /^\/(?:g\/[\w-]+\/)?c\/([\w-]{1,128})\/?$/
    : location.origin === "https://gemini.google.com"
      ? /^\/(?:u\/\d+\/)?app\/([\w-]{1,128})\/?$/
      : null;
  const id = route?.exec(location.pathname)?.[1];
  if (!id) return {error: "page"};

  // Read only known prose containers. Do not fall back to the page body,
  // sidebars, composer, attachments, or hidden reasoning.
  const excluded = 'script,style,template,textarea,input,button,nav,svg,[hidden],[inert],[aria-hidden="true"],[role="button"],[contenteditable="true"],model-thoughts,thinking-panel';
  const accessible = ".cdk-visually-hidden,.sr-only";
  function visible(element, omit) {
    if (element.closest(omit)) return false;
    return element.checkVisibility({opacityProperty: true, visibilityProperty: true});
  }
  function prose(root, omit) {
    const parts = [];
    function visit(node) {
      if (node.nodeType === Node.TEXT_NODE) {
        // A Gemini query can put its first line, even the entire prompt,
        // in the accessible label. Only strip the leading speaker cue.
        const label = node.parentElement.closest(accessible);
        const text = label && !parts.some(s => s.trim())
          ? node.textContent.replace(/^\s*You said(?:\s+|$)/, "")
          : node.textContent;
        parts.push(text);
        return;
      }
      if (!(node instanceof HTMLElement) || node.matches(omit)) return;
      const style = getComputedStyle(node);
      if (style.display === "none" || style.visibility !== "visible" || style.opacity === "0") return;
      const block = ["block", "list-item", "table-row", "flex", "grid"].includes(style.display);
      if (node.tagName === "BR" || block && parts.length && !parts.at(-1).endsWith("\n")) parts.push("\n");
      for (const child of node.childNodes) visit(child);
      if (block) parts.push("\n");
    }
    visit(root);
    return parts.join("").trim();
  }

  const encoder = new TextEncoder();
  const turns = chat ? 'main [data-message-author-role]' : 'user-query, model-response';
  function snapshot() {
    const messages = [];
    let bytes = 0;
    for (const turn of document.querySelectorAll(turns)) {
      const role = chat ? turn.dataset.messageAuthorRole : turn.matches("user-query") ? "user" : "assistant";
      if (role !== "user" && role !== "assistant") continue;
      const omit = !chat && role === "user" ? excluded : excluded + "," + accessible;
      const selector = chat
        ? role === "user" ? ".whitespace-pre-wrap, .markdown" : ".markdown"
        : role === "user" ? ".query-text, .query-text-line" : "message-content, .markdown";
      const bodies = [];
      for (const node of turn.querySelectorAll(selector)) {
        if (visible(node, omit) && node.closest(turns) === turn && !bodies.some(parent => parent.contains(node))) bodies.push(node);
      }
      const text = bodies.map(node => prose(node, omit)).filter(Boolean).join("\n");
      if (!text) continue;
      bytes += encoder.encode(text).length;
      if (bytes > 8 * 1024 * 1024 || messages.length >= 10000) return {error: "size"};
      // Never date a turn from a date quoted inside its prose, the
      // sidebar's "Today" grouping, or the time of collection.
      const stamps = [...turn.querySelectorAll("time[datetime]")].filter(node =>
        visible(node, excluded) && node.closest(turns) === turn && !bodies.some(body => body.contains(node)));
      const stamp = stamps.length === 1 ? stamps[0].dateTime : "";
      const postedAt = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,3})?(?:Z|[+-]\d\d:\d\d)$/.test(stamp) &&
        Number.isFinite(Date.parse(stamp)) ? new Date(stamp).toISOString() : undefined;
      messages.push({role, text, turn, postedAt});
    }
    return {messages, bytes};
  }

  let {messages, bytes} = snapshot();
  // The popup may be opened before the client has rendered its first turn.
  for (let attempt = 0; popupId && messages?.length === 0 && attempt < 8; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 400));
    if (current() !== start) return {error: "page"};
    ({messages, bytes} = snapshot());
  }
  if (!messages) return {error: "size"};
  if (!messages.length) return {error: "empty"};
  const initial = messages.length;

  // A chat may use a nested scroller, or lay its contents out bottom-up.
  function scrollArea() {
    for (let el = messages[0].turn.parentElement; el; el = el.parentElement) {
      if (!el.contains(messages.at(-1).turn)) continue;
      if (el.scrollHeight > el.clientHeight && el.clientHeight &&
          /(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY)) return el;
    }
    return document.scrollingElement;
  }

  // Earlier pages can prepend to the DOM or replace a window of turns.
  // Align a continuous overlap, never deduplicate individual utterances.
  function overlap(rows) {
    const first = messages[0];
    const index = rows.findIndex(row => row.turn === first.turn);
    const matches = [];
    for (let i = 0; i < rows.length; i++) {
      if (index >= 0 && i !== index) continue;
      const count = Math.min(rows.length - i, messages.length);
      if (index < 0 && count < 2) continue;
      let k = 0;
      while (k < count && rows[i+k].role === messages[k].role && rows[i+k].text === messages[k].text) k++;
      if (k === count) matches.push(i);
      if (matches.length > 1) return;
    }
    return matches[0];
  }

  async function earlier() {
    const area = scrollArea();
    if (!area || area.scrollHeight <= area.clientHeight) return "no-scroll";
    const reversed = getComputedStyle(area).flexDirection === "column-reverse";
    const top = () => reversed ? area.clientHeight - area.scrollHeight : 0;
    const move = y => area.scrollTo({top: y, behavior: "instant"});
    const original = area.scrollTop;
    const height = area.scrollHeight;
    const anchor = messages.at(-1).turn;
    const y = anchor.getBoundingClientRect().top;
    const deadline = Date.now() + 90000;
    let lastChange = Date.now(), lastHeight = height, gap = false, nudge = true;
    try {
      for (let step = 0; step < 180 && Date.now() < deadline; step++) {
        // Stop moving the page when the initiating popup has closed.
        if (popupId) {
          const active = await chrome.runtime.sendMessage({
            type: "capsule-progress", popupId, count: messages.length,
          }).catch(() => false);
          if (!active) return "changed";
        }
        if (current() !== start || !area.isConnected) return "changed";
        if (area.scrollTop > top() + 1 || nudge) {
          // Crossing the threshold triggers the same lazy loading as
          // scrolling by hand. Some sites start at the top already.
          if (nudge && area.scrollTop <= top() + 1) {
            // In a fixed-size window the next page can replace the old
            // one at scrollTop zero. Leaving and re-entering the threshold
            // on separate frames lets IntersectionObserver see both.
            move(top() + area.clientHeight);
            await new Promise(resolve => setTimeout(resolve, 180));
            if (current() !== start || !area.isConnected) return "changed";
          }
          move(top());
        }
        await new Promise(resolve => setTimeout(resolve, 450));
        if (current() !== start || !area.isConnected) return "changed";
        const page = snapshot();
        if (!page.messages) return "size";
        const added = overlap(page.messages);
        gap = added === undefined;
        nudge = added > 0;
        if (added > 0) {
          for (const row of page.messages.slice(0, added)) bytes += encoder.encode(row.text).length;
          if (bytes > 8 * 1024 * 1024 || added + messages.length > 10000) return "size";
          messages = page.messages.slice(0, added).concat(messages);
        }
        if (added > 0 || lastHeight !== area.scrollHeight || area.scrollTop > top() + 1) {
          lastChange = Date.now();
          lastHeight = area.scrollHeight;
        }
        if (Date.now() - lastChange >= 3600) {
          if (gap) return "gap";
          if (!area.querySelector('[aria-busy="true"],[role="progressbar"],mat-progress-spinner')) return "settled";
        }
      }
      return gap ? "gap" : "limit";
    } finally {
      if (current() === start && area.isConnected) {
        if (anchor.isConnected) move(area.scrollTop + anchor.getBoundingClientRect().top - y);
        else move(original + (reversed ? 0 : area.scrollHeight - height));
      }
    }
  }
  const reason = expand ? await earlier() : "snapshot";
  if (reason === "size") return {error: "size"};
  if (reason === "changed") return {error: "page"};
  const client = chat ? "chatgpt" : "gemini";
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(client + ":" + id));
  if (start !== current()) return {error: "page"};
  const conversation = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  return {format: "capsule.browser.v1", client, conversation,
    messages: messages.map(({role, text, postedAt}) => ({role, text, ...(postedAt ? {postedAt} : {})})),
    ...(expand ? {coverage: {initial, reason}} : {})};
}

// Chrome also injects this function on its own. Only collect links in
// navigation controls. Never treat a link in a message as a conversation.
export async function listChats(job, expected, openSidebar = false) {
  const site = location.origin;
  const chat = site === "https://chatgpt.com";
  if (!chat && site !== "https://gemini.google.com") return;
  const account = url => /^\/u\/\d+\//.exec(url.pathname)?.[0] || "";
  const route = chat ? /^\/(?:g\/[\w-]+\/)?c\/([\w-]{1,128})\/?$/ : /^\/(?:u\/\d+\/)?app\/([\w-]{1,128})\/?$/;
  const items = new Map();
  function add(url, title, current) {
    const id = route.exec(url.pathname)?.[1];
    if (!id || url.origin !== site || items.has(id) || url.username || url.password) return;
    if (!chat && (account(url) !== account(location) || url.searchParams.has("authuser"))) return;
    items.set(id, {url: site + url.pathname.replace(/\/$/, ""), title: title.trim().slice(0, 160), current});
  }
  const start = site + location.pathname.replace(/\/$/, "");
  if (expected && start !== expected) return;
  const menu = 'nav, aside, [role="navigation"], mat-sidenav, side-navigation-content, [data-testid="history-sidebar"]';
  const omit = '[data-message-author-role],user-query,model-response,[hidden],[inert],[aria-hidden="true"]';
  const visible = node => !node.closest(omit) && node.checkVisibility({opacityProperty: true, visibilityProperty: true});
  const limit = job ? 2000 : 100;
  function scan() {
    const areas = new Set();
    add(new URL(location.href), document.title, true);
    for (const a of document.querySelectorAll(':is(' + menu + ') a[href]')) {
      if (!(a instanceof HTMLAnchorElement) || !visible(a)) continue;
      const url = new URL(a.href);
      add(url, a.innerText || a.getAttribute("aria-label") || "", false);
      if (items.size >= limit) break;
      if (!job || url.origin !== site || !route.test(url.pathname)) continue;
      for (let el = a.parentElement; el && el !== document.body; el = el.parentElement) {
        if (el.scrollHeight > el.clientHeight && el.clientHeight &&
            /(auto|scroll|overlay)/.test(getComputedStyle(el).overflowY)) {
          areas.add(el);
          break;
        }
      }
    }
    return areas;
  }
  const report = reason => ({site, items: [...items.values()], reason});
  if (!job && !openSidebar) { scan(); return report("snapshot"); }

  // Automatic scans run on a disposable copy of the page. Do not click
  // arbitrary "more" links, composer controls, or links inside a message.
  const toggle = document.querySelector('button[data-testid="open-sidebar-button"],button[data-test-id="side-nav-menu-button"][aria-expanded="false"],button[aria-label="Open sidebar"],button[aria-label="打开边栏"]');
  if (toggle && visible(toggle) && !toggle.closest('main,form')) toggle.click();
  if (!job) { scan(); return report("snapshot"); }
  const until = Date.now() + 120000;
  let quiet = 0, previous = "", hasSidebar = false;
  while (Date.now() < until) {
    if (site + location.pathname.replace(/\/$/, "") !== start) return;
    const areas = scan();
    if (items.size >= limit) return report("limit");
    hasSidebar = [...items.values()].some(item => !item.current);
    const active = await chrome.runtime.sendMessage({type:"capsule-sidebar", job, count:items.size}).catch(() => false);
    if (!active) return;
    let moved = false;
    for (const area of areas) {
      const bottom = area.scrollHeight - area.clientHeight;
      if (area.scrollTop < bottom - 1) {
        // Overlap successive windows even if the site recycles the link nodes.
        area.scrollTo({top: Math.min(bottom, area.scrollTop + Math.max(1, area.clientHeight * 0.8)), behavior: "instant"});
        moved = true;
      }
    }
    const state = items.size + ":" + [...areas].map(el => el.scrollHeight).join(",");
    const busy = document.querySelector(':is(' + menu + ') :is([aria-busy="true"],[role="progressbar"],mat-progress-spinner)');
    quiet = !moved && !busy && state === previous ? quiet + 1 : 0;
    if (quiet >= (hasSidebar ? 7 : 12)) return report(hasSidebar ? "settled" : "sidebar");
    previous = state;
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  return report("limit");
}
