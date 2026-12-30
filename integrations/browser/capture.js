import {guarded} from "./limits.js";
import {doubaoChat} from "./doubao.js";

// Chrome serializes this function into the isolated world of the active tab.
// Keep the URL check here so navigation between clicking and reading fails closed.
export async function captureChat(expected, expand = false, popupId, clock, activityClock) {
  const chat = location.origin === "https://chatgpt.com";
  const current = () => !chat && new URL(location.href).searchParams.has("authuser") ?
    null : location.origin + location.pathname.replace(/\/$/, "");
  const start = current();
  const route = chat
    ? /^\/(?:g\/[\w-]+\/)?c\/([\w-]{1,128})\/?$/
    : location.origin === "https://gemini.google.com"
      ? /^\/(?:u\/\d+\/)?(?:app|gem\/[a-f0-9]{1,64})\/([\w-]{1,128})\/?$/
      : null;
  const id = route?.exec(location.pathname)?.[1];
  if (!id || !start) return {error: "page"};
  if (expected && start !== expected) {
    // Project chats and Gem chats can acquire a prefix on navigation.
    // Never relax origin, chat ID or Gemini account checks.
    const target = new URL(expected);
    const account = path => /^\/u\/\d+\//.exec(path)?.[0];
    if (target.origin !== location.origin || route.exec(target.pathname)?.[1] !== id ||
        (!chat && (account(target.pathname) !== account(location.pathname) || target.searchParams.has("authuser"))))
      return {error: "page"};
  }

  // Read only known prose containers. Do not fall back to the page body,
  // sidebars, composer, attachments, or hidden reasoning.
  const excluded = 'script,style,template,textarea,input,button,nav,svg,[hidden],[inert],[aria-hidden="true"],[role="button"],[contenteditable="true"],model-thoughts,thinking-panel,aside,[data-turn-section="disclosure"],[data-turn-response]:not([data-turn-response="answer"]),[data-markdown-file-preview]';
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
  // Both layouts can appear in the same page. A modern prompt and its
  // reply can share a turn key, with no author role or main element.
  const prompt = "[data-user-message-bubble]";
  const answer = '[data-markdown-text-style="assistant-message"]';
  const direct = prompt + "," + answer;
  const turns = chat
    ? ':is(main,[role="main"],[data-testid^="conversation-turn-"]) [data-message-author-role],'
      + ':is(main,[role="main"]) :is(article,section):is([data-turn="user"],[data-turn="assistant"])'
    : 'user-query, model-response';
  const candidates = chat ? turns + ',:is(main,[role="main"],[data-chatgpt-conversation-selection-target],'
    + '[data-app-action-timeline-scroll],[data-turn-key]) :is(' + direct + ')' : turns;
  // A client-side route can change before the previous transcript unmounts.
  // This weak set lives only in the extension's isolated work-tab document.
  if (chat && globalThis.capsulePreviousBubbles) {
    if ([...document.querySelectorAll(candidates)].some(node =>
      globalThis.capsulePreviousBubbles.has(node) && visible(node, excluded))) return {error:"changing"};
    delete globalThis.capsulePreviousBubbles;
  }
  if (!chat && globalThis.capsulePreviousGemini) {
    if ([...document.querySelectorAll(candidates)].some(node =>
      (globalThis.capsulePreviousGeminiNodes?.has(node) || globalThis.capsulePreviousGemini.has(node.parentElement?.id)) &&
      visible(node, excluded))) return {error:"changing"};
    delete globalThis.capsulePreviousGemini;
    delete globalThis.capsulePreviousGeminiNodes;
  }
  // Read only publication metadata bound to a single message. Prose,
  // sidebar recency, and shared question/answer containers aren't clocks.
  function calendar(value) {
    return /^20\d\d-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) &&
      new Date(value).toISOString().slice(0, 10) === value ? value : undefined;
  }
  function timestamp(value) {
    if (!value || value.length > 96) return;
    const stamp = value.trim().replace(/\s+/g, " ");
    if (/^(?:\d{10}(?:\.\d{1,9})?|\d{13})$/.test(stamp)) {
      const ms = stamp.length === 13 && !stamp.includes(".") ? Number(stamp) : Number(stamp) * 1000;
      if (ms >= Date.UTC(2000, 0) && ms < Date.UTC(2100, 0)) return new Date(ms).toISOString();
      return;
    }
    if (calendar(stamp.slice(0, 10)) &&
        /^(?:20\d\d-\d\d-\d\d)[T ](?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:(?:0\d|1[0-3]):[0-5]\d|14:00))$/.test(stamp)) {
      const ms = Date.parse(stamp.replace(" ", "T"));
      if (Number.isFinite(ms)) return new Date(ms).toISOString();
    }
    // A labeled calendar day is useful for a year. Preserve its precision
    // rather than fabricating a time or guessing a time zone.
    const date = stamp.replace(/(?:[T, ]+| at )(?:上午|下午)?\s*(?:[01]?\d|2[0-3]):[0-5]\d(?::[0-5]\d)?(?: [AP]M)?$/i, "");
    const numeric = /^(20\d\d)(?:年|-|\/)(\d{1,2})(?:月|-|\/)(\d{1,2})日?$/.exec(date);
    const english = /^([A-Z][a-z]+) (\d{1,2}), (20\d\d)$/.exec(date);
    if (numeric) return calendar(numeric[1] + "-" + numeric[2].padStart(2,"0") + "-" + numeric[3].padStart(2,"0"));
    if (english) {
      const months = "January February March April May June July August September October November December".split(" ");
      const month = months.findIndex(name => name === english[1] || name.slice(0,3) === english[1]) + 1;
      return calendar(english[3] + "-" + String(month).padStart(2,"0") + "-" + english[2].padStart(2,"0"));
    }
  }
  function messageDate(turn, bodies, role, modern) {
    const values = new Set();
    const accept = raw => { const parsed = timestamp(raw); if (parsed) values.add(parsed); };
    const attributes = node => {
      for (const key of ["messageTimestamp","timestamp","createdAt","createTime","postedAt"]) accept(node.dataset[key]);
    };
    attributes(turn);
    const marker = 'time,.query-timestamp,.response-timestamp,.message-timestamp,[data-message-timestamp],[data-testid="message-timestamp"]';
    let root = turn;
    if (chat) {
      const owner = turn.closest('[data-message-id],[data-turn="' + role + '"],[data-message-author-role="' + role + '"]');
      if (owner && owner !== turn && owner.querySelectorAll(modern ? direct : "[data-message-author-role]").length === 1) {
        root = owner;
        attributes(owner);
      }
    }
    for (const node of root.querySelectorAll(marker)) {
      if (bodies.some(body => body.contains(node)) || !visible(node, excluded) ||
          node.closest('blockquote,pre,code,[data-testid="citation"]')) continue;
      if (node.matches(".query-timestamp") && role !== "user" || node.matches(".response-timestamp") && role !== "assistant") continue;
      if (node.closest(candidates) && ![root,turn].includes(node.closest(candidates))) continue;
      attributes(node);
      if (node.hasAttribute("datetime")) accept(node.getAttribute("datetime"));
      else {
        accept(node.title);
        accept(node.getAttribute("aria-label"));
        accept(node.textContent);
      }
    }
    if (!values.size && clock) {
      // Read while this bubble is still mounted. Only bounded strings
      // cross the page boundary and the isolated reader validates them.
      const receive = event => {
        if (event.target === turn && typeof event.detail === "string") accept(event.detail);
      };
      turn.addEventListener(clock + "-time", receive);
      try { turn.dispatchEvent(new CustomEvent(clock, {detail:role, bubbles:true})); }
      finally { turn.removeEventListener(clock + "-time", receive); }
    }
    const instants = [...values].filter(value => value.length > 10);
    if (instants.length === 1) return {date:instants[0]};
    if (values.size === 1) return {date:[...values][0]};
    if (!chat && !values.size && activityClock) {
      const receive = event => {
        if (event.target === turn && typeof event.detail === "string") accept(event.detail);
      };
      turn.addEventListener(activityClock + "-time", receive);
      try { turn.dispatchEvent(new Event(activityClock, {bubbles:true})); }
      finally { turn.removeEventListener(activityClock + "-time", receive); }
      if (values.size === 1) return {date:[...values][0],activity:true};
    }
    return {};
  }
  function mergeDate(old, next) {
    if (!next?.date || old.text !== next.text || old.conflict) return;
    if (!old.date || old.date === next.date) {
      if (!old.date || !next.activity) old.activity = next.activity;
      old.date = next.date;
    }
    else {
      old.conflict = true;
      old.date = undefined;
    }
  }

  function snapshot() {
    const messages = [];
    let bytes = 0;
    for (const turn of document.querySelectorAll(candidates)) {
      const modern = chat && turn.matches(direct);
      if (modern && turn.parentElement.closest(candidates)) continue;
      if (chat && !modern && !turn.hasAttribute("data-message-author-role") && turn.querySelector("[data-message-author-role]")) continue;
      const role = modern ? (turn.matches(prompt) ? "user" : "assistant")
        : chat ? (turn.dataset.messageAuthorRole || turn.dataset.turn) : turn.matches("user-query") ? "user" : "assistant";
      if (role !== "user" && role !== "assistant") continue;
      const omit = !chat && role === "user" ? excluded : excluded + "," + accessible;
      const selector = chat
        ? role === "user" ? prompt + ", .whitespace-pre-wrap, .markdown, .user-message-bubble-color" : answer + ", .markdown"
        : role === "user" ? ".query-text, .query-text-line" : "message-content, .markdown";
      const bodies = [];
      for (const node of modern ? [turn] : turn.querySelectorAll(selector)) {
        if (visible(node, omit) && (modern || node.closest(turns) === turn) && !bodies.some(parent => parent.contains(node))) bodies.push(node);
      }
      const text = bodies.map(node => prose(node, omit)).filter(Boolean).join("\n");
      if (!text) continue;
      bytes += encoder.encode(text).length;
      if (bytes > 8 * 1024 * 1024 || messages.length >= 10000) return {error: "size"};
      const {date,activity} = messageDate(turn, bodies, role, modern);
      const key = chat && turn.closest("[data-turn-key]")?.dataset.turnKey;
      const container = !chat && turn.parentElement;
      const gemini = container && /^[a-f0-9]{1,64}$/.test(container.id) &&
        container.closest("infinite-scroller") && document.getElementById(container.id) === container ?
        container.id + ":" + role : undefined;
      messages.push({role, text, turn, date, activity, key, gemini});
    }
    return {messages, bytes};
  }

  let {messages, bytes} = snapshot();
  // The popup may be opened before the client has rendered its first turn.
  for (let attempt = 0; popupId && messages?.length === 0 && attempt < 8; attempt++) {
    await new Promise(resolve => setTimeout(resolve, 400));
    const limit = globalThis.capsuleSiteLimit?.();
    if (limit) return limit;
    if (current() !== start) return {error: "page"};
    ({messages, bytes} = snapshot());
  }
  if (!messages) return {error: "size"};
  if (!messages.length) return {error: "empty", layout: !!document.querySelector(candidates)};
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
      if (index < 0 && count < 2 && !first.key) continue;
      let k = 0;
      while (k < count && rows[i+k].key === messages[k].key && rows[i+k].gemini === messages[k].gemini &&
        rows[i+k].role === messages[k].role && rows[i+k].text === messages[k].text) k++;
      if (k === count) matches.push(i);
      if (matches.length > 1) return;
    }
    if (matches.length === 1) {
      for (let i = matches[0]; i < rows.length && i - matches[0] < messages.length; i++)
        mergeDate(messages[i - matches[0]], rows[i]);
    }
    return matches[0];
  }

  // Gemini may finish rendering rich text *after* prepending older turns.
  // Replace the snapshot only if every old turn/role is still present,
  // uniquely and in order. A recycled viewport still needs overlap().
  function geminiRefresh(rows) {
    if (chat || rows.length < messages.length || !rows.every(r=>r.gemini)) return;
    const positions = new Map(rows.map((row,i)=>[row.gemini,i]));
    if (positions.size !== rows.length) return;
    let last = -1, changed = false;
    for (const old of messages) {
      const next = positions.get(old.gemini);
      if (next === undefined || next <= last) return;
      last = next;
      if (rows[next].text !== old.text) changed = true;
      else mergeDate(rows[next],old);
    }
    return {added:rows.length - messages.length,changed};
  }

  // ChatGPT virtualizes a turn's prompt and answer independently. A new
  // viewport can fill in prompts *inside* the overlap, not just before it.
  // Require contiguous, ordered keys and preserve all bubbles per role.
  function groupTurns(rows) {
    const groups = [];
    const seen = new Set();
    for (const row of rows) {
      if (!row.key) return;
      if (groups.at(-1)?.key !== row.key) {
        if (seen.has(row.key)) return;
        seen.add(row.key);
        groups.push({key:row.key, user:[], assistant:[]});
      }
      groups.at(-1)[row.role].push(row);
    }
    return groups;
  }

  function mergeTurns(rows, filling = false) {
    const incoming = groupTurns(rows);
    if (!incoming?.length) return;
    const offset = filling ? 0 : incoming.findIndex(group => group.key === messages[0].key);
    const startAt = filling ? messages.findIndex(row => row.key === incoming[0].key) : 0;
    if (offset < 0 || startAt < 0) return;
    const merged = [];
    let cursor = startAt, extraBytes = 0;
    for (const [i, group] of incoming.entries()) {
      const previous = {user:[], assistant:[]};
      // The last turn may not have mounted in the initial viewport. On
      // the return pass, append only after matching through the known
      // tail. A disjoint viewport or a repeated key still means a gap.
      const extendsTail = filling && i > 0 && cursor === messages.length;
      if (i < offset || extendsTail) {
        if (messages.some(row => row.key === group.key)) return;
      } else {
        if (messages[cursor]?.key !== group.key) return;
        while (messages[cursor]?.key === group.key) {
          const row = messages[cursor++];
          previous[row.role].push(row);
        }
      }
      // Formatting can change after a reply mounts. Keep the first read
      // for an existing role and fill only the roles that were absent.
      for (const role of ["user", "assistant"]) {
        if (previous[role].length) {
          if (group[role].length && group[role].length !== previous[role].length) return;
          previous[role].forEach((row, index) => mergeDate(row, group[role][index]));
          merged.push(...previous[role]);
        } else {
          for (const row of group[role]) extraBytes += encoder.encode(row.text).length;
          merged.push(...group[role]);
        }
      }
    }
    const added = merged.length - (cursor - startAt);
    if (added) {
      bytes += extraBytes;
      messages = messages.slice(0, startAt).concat(merged, messages.slice(cursor));
    }
    return added;
  }

  let interrupted;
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
    const deadline = Date.now() + (chat ? 180000 : 90000);
    const keyed = chat && !!groupTurns(messages);
    const tooLarge = () => bytes > 8 * 1024 * 1024 || messages.length > 10000;
    async function continuing() {
      interrupted = globalThis.capsuleSiteLimit?.();
      if (interrupted) return false;
      if (popupId && !await chrome.runtime.sendMessage({
        type: "capsule-progress", popupId, count: messages.length,
      }).catch(() => false)) return false;
      return current() === start && area.isConnected;
    }

    // On fast prepends some bubbles never mount on the way up. Revisit
    // incomplete turns and any tail below the initial viewport.
    async function fillMissing() {
      const bottom = () => reversed ? 0 : area.scrollHeight - area.clientHeight;
      if (original >= (reversed ? 0 : height - area.clientHeight) - 1 &&
          !groupTurns(messages).some(group => !group.user.length || !group.assistant.length)) return "settled";
      for (let step = 0; step < 400 && Date.now() < deadline; step++) {
        if (area.scrollTop >= bottom() - 1) return "settled";
        if (!await continuing()) return "changed";
        move(area.scrollTop + area.clientHeight * 0.75);
        // The timeline may render only spacers during a viewport swap.
        // Hold this position until the keys overlap again. Even reaching
        // the bottom during the swap must not turn a gap into success.
        for (let attempt = 0; ; attempt++) {
          await new Promise(resolve => setTimeout(resolve, attempt ? 250 : 160));
          if (current() !== start || !area.isConnected) return "changed";
          const page = snapshot();
          if (!page.messages) return "size";
          if (mergeTurns(page.messages, true) !== undefined) break;
          if (attempt >= 8 || Date.now() >= deadline) return "gap";
          if (!await continuing()) return "changed";
        }
        if (tooLarge()) return "size";
      }
      return "limit";
    }

    let lastChange = Date.now(), lastHeight = height, gap = false, nudge = true;
    let retries = 0;
    const visited = new WeakSet();
    try {
      for (let step = 0; step < (keyed ? 400 : 180) && Date.now() < deadline; step++) {
        if (!await continuing()) return "changed";
        // Gemini can leave a code block as a busy placeholder until it
        // intersects the viewport. Visit it, then resnapshot the same
        // turns and return to the top. Never ignore a pending loader.
        const block = !chat && !gap && [...area.querySelectorAll('model-response message-content code-block [aria-busy="true"]')]
          .find(node => !visited.has(node) && visible(node,excluded) && node.clientHeight);
        if (block) {
          visited.add(block);
          const offset = block.getBoundingClientRect().top - area.getBoundingClientRect().top;
          move(area.scrollTop + offset - area.clientHeight / 3);
          for (let n = 0; n < 6 && block.isConnected && block.ariaBusy === "true"; n++) {
            await new Promise(resolve => setTimeout(resolve, 200));
            if (!await continuing()) return "changed";
          }
          lastChange = Date.now();
        } else if (keyed && gap) {
          // A prepend can move the viewport by several screens. Walk
          // back toward the last known turn before trying to advance.
          if (++retries > 10) return "gap";
          move(area.scrollTop + area.clientHeight * 0.65);
        } else if (area.scrollTop > top() + 1 || nudge) {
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
          // Virtualized threads can unmount every overlapping turn on
          // a jump to zero. Keep some of the previous viewport in view.
          move(keyed ? Math.max(top(), area.scrollTop - area.clientHeight * 0.65) : top());
        }
        await new Promise(resolve => setTimeout(resolve, keyed ? 220 : 450));
        if (current() !== start || !area.isConnected) return "changed";
        const page = snapshot();
        if (!page.messages) return "size";
        const refresh = geminiRefresh(page.messages);
        const added = refresh ? refresh.added : keyed ? mergeTurns(page.messages) : overlap(page.messages);
        gap = added === undefined;
        if (!gap) retries = 0;
        nudge = added > 0;
        if (refresh) {
          messages = page.messages;
          bytes = page.bytes;
          if (refresh.changed) lastChange = Date.now();
        } else if (!keyed && added > 0) {
          for (const row of page.messages.slice(0, added)) bytes += encoder.encode(row.text).length;
          messages = page.messages.slice(0, added).concat(messages);
        }
        if (tooLarge()) return "size";
        if (added > 0 || lastHeight !== area.scrollHeight || area.scrollTop > top() + 1) {
          lastChange = Date.now();
          lastHeight = area.scrollHeight;
        }
        if (Date.now() - lastChange >= 3600) {
          if (gap) return "gap";
          const busy = [...area.querySelectorAll('[aria-busy="true"],[role="progressbar"],mat-progress-spinner')]
            .some(node => node.checkVisibility({opacityProperty:true,visibilityProperty:true}));
          if (!busy) return keyed ? await fillMissing() : "settled";
        }
      }
      return gap ? "gap" : "limit";
    } finally {
      if (!interrupted && current() === start && area.isConnected) {
        if (anchor.isConnected) move(area.scrollTop + anchor.getBoundingClientRect().top - y);
        else move(original + (reversed ? 0 : area.scrollHeight - height));
      }
    }
  }
  const reason = expand ? await earlier() : "snapshot";
  if (expand) {
    const limit = interrupted || globalThis.capsuleSiteLimit?.();
    if (limit) return limit;
  }
  if (reason === "size") return {error: "size"};
  if (reason === "changed") return {error: "page"};
  const client = chat ? "chatgpt" : "gemini";
  const hash = await crypto.subtle.digest("SHA-256", encoder.encode(client + ":" + id));
  if (start !== current()) return {error: "page"};
  const conversation = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
  return {format: "capsule.browser.v1", client, conversation,
    messages: messages.map(({role, text, date, activity}) => ({role, text,
      ...(date && activity ? {timeBasis:"activity"} : {}),
      ...(!date ? {} : date.length === 10 ? {postedOn:date} : {postedAt:date})})),
    ...(expand ? {coverage: {initial, reason}} : {})};
}

// Rendering frameworks keep message metadata in the page world. Only inspect
// the mounted bubble being read, never a global store, transcript or request.
// The listener has no extension capabilities and receives no conversation text.
export function messageClock(clock) {
  const chat = location.origin === "https://chatgpt.com";
  if (!chat && location.origin !== "https://gemini.google.com") return;
  const start = location.pathname;
  const selector = '[data-user-message-bubble],[data-markdown-text-style="assistant-message"],[data-message-author-role]';
  const own = (object, key) => object && Object.getOwnPropertyDescriptor(object, key)?.value;
  function read({target, detail:role}) {
    if (location.pathname !== start || !(target instanceof HTMLElement) ||
        !["user","assistant"].includes(role) || !target.checkVisibility()) return;
    const values = new Set();
    function times(message) {
      for (const key of ["create_time","createTime","createdAt","created_at","postedAt","messageTimestamp"]) {
        const value = own(message, key);
        if (typeof value === "number" || typeof value === "string" && value.length <= 96) values.add(String(value));
      }
    }
    if (chat) {
      const user = target.matches('[data-user-message-bubble],[data-message-author-role="user"],[data-turn="user"]');
      if (user !== (role === "user") || !user &&
          !target.matches('[data-markdown-text-style="assistant-message"],[data-message-author-role="assistant"],[data-turn="assistant"]')) return;
      const owner = target.closest("[data-message-id],[data-chatgpt-selection-message-id],[data-chatgpt-search-message-ids]");
      if (!owner || owner.querySelectorAll(selector).length > 1) return;
      const id = owner.dataset.messageId || owner.dataset.chatgptSelectionMessageId || owner.dataset.chatgptSearchMessageIds;
      if (!/^[\w-]{1,128}(?: [\w-]{1,128}){0,31}$/.test(id || "")) return;
      const ids = id.split(" ");
      const boundary = target.closest("[data-turn-key],article,section,main");
      const turnKey = boundary?.dataset.turnKey;
      function sentTime(entry) {
        if (!turnKey || own(entry,"turnKey") !== turnKey) return;
        const clocks = own(entry,"timestampTurns"), items = own(own(entry,"turn"),"items");
        if (!Array.isArray(clocks) || !Array.isArray(items) || clocks.length > 100 || items.length > 500) return;
        // In a grouped turn the clock list is separate from the bubbles.
        // Bind the message ID first. A merged answer can point to several
        // source IDs. Every ID must belong to the same displayed answer.
        const bound = items.filter(item => ids.includes(own(item,"messageId")));
        if (bound.length !== 1) return;
        const item = bound[0], sources = own(item,"sourceMessageIds");
        if (ids.length > 1 && (!Array.isArray(sources) || !ids.every(key => sources.includes(key)))) return;
        const matches = clocks.filter(item => own(item,"role") === role);
        // Some edits group multiple exchanges. An unambiguous position
        // requires aligned arrays, the displayed type and the same role.
        const position = items.indexOf(item);
        const aligned = items.length === clocks.length && own(item,"type") === role + "-message" &&
          own(clocks[position],"role") === role;
        const match = matches.length === 1 ? matches[0] : aligned ? clocks[position] : null;
        const ms = own(match,"sentAtMs");
        if (Number.isFinite(ms) && ms >= Date.UTC(2000,0) && ms < Date.UTC(2100,0))
          values.add(new Date(ms).toISOString());
      }
      function inspect(props) {
        sentTime(own(props,"entry"));
        for (const key of ["message",role === "user" ? "userMessage" : "assistantMessage"]) {
          const m = own(props, key);
          if (own(m,"id") === id && (own(own(m,"author"),"role") ?? own(m,"role")) === role) times(m);
        }
      }
      // Stop at the turn boundary, even when a parent happens to have
      // a "message" prop (for example a conversation preview).
      let node = target;
      for (let depth=0; node && depth<24; depth++, node=node.parentElement) {
        for (const key of Object.keys(node)) {
          if (key.startsWith("__reactProps$")) inspect(own(node,key));
          if (!key.startsWith("__reactFiber$")) continue;
          let fiber = own(node,key);
          for (let i=0; fiber && i<16; i++, fiber=own(fiber,"return")) {
            const host = own(fiber,"stateNode");
            if (host instanceof Element && host !== node) break;
            inspect(own(fiber,"memoizedProps"));
          }
        }
        if (node === boundary || !turnKey && node === owner) break;
      }
    } else {
      if (!target.matches(role === "user" ? "user-query" : "model-response")) return;
      const component = window.ng?.getComponent?.(target);
      for (const instance of [target, component]) {
        times(instance);
        const message = own(instance,role === "user" ? "userMessage" : "assistantMessage");
        if (message) times(message);
      }
    }
    for (const detail of values) target.dispatchEvent(new CustomEvent(clock + "-time", {detail}));
  }
  const stop = () => {
    clearTimeout(timer);
    document.removeEventListener(clock, read);
    document.removeEventListener(clock + "-stop", stop);
  };
  // Match the 180 s ChatGPT and 90 s Gemini expansion budgets. Normal
  // reads remove this listener in finally, including on cancellation.
  const timer = setTimeout(stop, chat ? 200000 : 110000);
  document.addEventListener(clock, read);
  document.addEventListener(clock + "-stop", stop);
  return true;
}

// Do not request a chain for each stability probe. The Doubao reader
// checks the selected route again before and after every page request.
export function probeChat(tabId, expected) {
  return expected.startsWith("https://www.doubao.com/") ?
    guarded(tabId,doubaoChat,[expected,true]) : guarded(tabId,captureChat,[expected]);
}

export async function readChat(tabId, expected, expand = true, popupId = null, activityClock = null, diagnostics = false) {
  if (expected.startsWith("https://www.doubao.com/")) return guarded(tabId,doubaoChat,[expected,false,popupId,diagnostics]);
  const target = {tabId}, key = crypto.randomUUID();
  const clock = await chrome.scripting.executeScript({target,world:"MAIN",func:messageClock,args:[key]})
    .then(frames => frames[0]?.result ? key : null).catch(() => null);
  try {
    return await guarded(tabId,captureChat,[expected,expand,popupId,clock,activityClock]);
  } finally {
    if (clock) await chrome.scripting.executeScript({target,func:name => {
      document.dispatchEvent(new Event(name + "-stop"));
    },args:[clock]}).catch(() => {});
  }
}

// Called in a work tab or a tab explicitly selected for collection. ChatGPT
// can serve an interstitial on navigation even when its sidebar works.
export function followChatLink(expected) {
  const route = /^\/(?:g\/[\w-]+\/)?c\/([\w-]{1,128})\/?$/;
  const target = new URL(expected);
  const id = route.exec(target.pathname)?.[1];
  if (!id || location.origin !== "https://chatgpt.com" || target.origin !== location.origin ||
      target.search || target.hash || target.username || target.password) return false;
  const from = route.exec(location.pathname)?.[1];
  if (!from && location.pathname !== "/") return false;
  if (from === id) return true;
  const skip = '[hidden],[inert],[aria-hidden="true"],[data-message-author-role],[data-turn-key],[contenteditable="true"]';
  const link = [...document.querySelectorAll(':is(nav,aside,[role="navigation"],[data-testid="history-sidebar"]) a[href]')]
    .find(a => a instanceof HTMLAnchorElement && !a.closest(skip) && !a.hasAttribute("download") &&
      (!a.target || a.target === "_self") && !a.hasAttribute("ping") &&
      a.href.replace(/\/$/, "") === expected && a.checkVisibility({opacityProperty:true, visibilityProperty:true}));
  if (!link) return false;

  // Return immediately. A regular link can unload this script's document
  // before an async wait resolves. readOne polls the destination instead.
  // The home page can retain hidden transcripts for instant re-opening.
  // Guard only the outgoing chat's visible bubbles, never cached targets.
  const old = from ? [...document.querySelectorAll(
    '[data-message-author-role],[data-user-message-bubble],[data-markdown-text-style="assistant-message"],'
    + '[data-turn="user"],[data-turn="assistant"]')].filter(el => !el.closest('[hidden],[inert],[aria-hidden="true"]') &&
      el.checkVisibility({opacityProperty:true, visibilityProperty:true})) : [];
  globalThis.capsulePreviousBubbles = new WeakSet(old);
  link.click();
  return true;
}

// A verification page is not an empty transcript. Don't click the prompt.
export function needsVerification() {
  return performance.getEntriesByType("navigation")[0]?.responseStatus === 403 &&
    !!document.querySelector('script[src*="/challenge-platform/"],#challenge-running,#challenge-form,#challenge-stage');
}

// Chrome also injects this function on its own. Only collect links in
// navigation controls. Never treat a link in a message as a conversation.
export async function listChats(job, expected, openSidebar = false, wanted, mode, rewind = true) {
  const site = location.origin;
  const chat = site === "https://chatgpt.com";
  const doubao = site === "https://www.doubao.com";
  if (!chat && !doubao && site !== "https://gemini.google.com") return;
  const ambiguousAccount = () => !chat && !doubao && new URL(location.href).searchParams.has("authuser");
  if (ambiguousAccount()) return {error:"page"};
  if (doubao && !/^\/chat(?:\/(?:bot\/chat\/)?\d{1,32})?\/?$/.test(location.pathname)) return;
  const account = url => /^\/u\/\d+\//.exec(url.pathname)?.[0] || "";
  const route = doubao ? /^\/chat\/(?:bot\/chat\/)?(\d{1,32})\/?$/ :
    chat ? /^\/(?:g\/[\w-]+\/)?c\/([\w-]{1,128})\/?$/ :
    /^\/(?:u\/\d+\/)?(?:app|gem\/[a-f0-9]{1,64})\/([\w-]{1,128})\/?$/;
  // A new Gemini work tab initially mounts just one page of the sidebar.
  // Seek only a previously discovered link on the same account.
  if (wanted) {
    const target = new URL(wanted);
    if (chat || doubao || !(route.test(location.pathname) || /^\/(?:u\/\d+\/)?app\/?$/.test(location.pathname)) ||
        target.search || target.hash || account(target) !== account(location) ||
        target.origin !== site || !route.test(target.pathname)) return;
  }
  const items = new Map();
  const diagnostic = mode === "diagnose";
  let hasSidebar = false;
  function add(url, title, current) {
    const id = route.exec(url.pathname)?.[1];
    if (!id || url.origin !== site || url.username || url.password) return;
    if (!chat && (account(url) !== account(location) || url.searchParams.has("authuser"))) return;
    // Gemini's app download link also matches the shape of a chat URL.
    if (!chat && !doubao && id === "download") return;
    // The only sidebar entry can be the already-open conversation.
    if (!current) hasSidebar = true;
    // A mounted link can supply the open chat's name after its URL was
    // recorded. Never substitute a generic tab title or another chat's name.
    const existing = items.get(id);
    const item = existing || {url: site + url.pathname.replace(/\/$/, ""), current};
    if (!item.title && title && title.length <= 4096) {
      const name = title.replace(/[\p{Cc}\p{Cf}\p{Z}]+/gu, " ").trim();
      if (name) item.title = name;
    }
    if (!existing) items.set(id, item);
  }
  const start = site + location.pathname.replace(/\/$/, "");
  if (expected && start !== expected) return;
  const menu = doubao ? '#flow_chat_sidebar,[data-testid="flow_chat_sidebar"],[data-testid="conversation-list-v2-visible"]' :
    'nav, aside, [role="navigation"], mat-sidenav, side-navigation-content, [data-testid="history-sidebar"]';
  const omit = '[data-message-author-role],user-query,model-response,[hidden],[inert],[aria-hidden="true"]' +
    (doubao ? ',[data-testid="archived-section-visible"],[data-testid="union_message"],[data-sidebar-item-actions],[contenteditable="true"]' : "");
  const links = ':is(' + menu + ') ' + (doubao ?
    ':is(a[href],[data-testid="conversation-list-v2-item"][data-conversation-id])' : 'a[href]');
  const visible = node => !node.closest(omit) && node.checkVisibility({opacityProperty: true, visibilityProperty: true});
  const limit = job || wanted ? 2000 : 100;
  let sample;
  function scan() {
    sample = {links:0, hidden:0, otherAccount:0, recognized:0, mounted:0,
      viewport:innerHeight, width:innerWidth, background:document.hidden};
    const areas = new Set();
    add(new URL(location.href), "", true);
    for (const a of document.querySelectorAll(links)) {
      const anchor = a instanceof HTMLAnchorElement;
      if (!anchor && !doubao) continue;
      sample.links++;
      if (!visible(a)) { sample.hidden++; continue; }
      const rowId = doubao && a.closest('[data-conversation-id]')?.dataset.conversationId;
      if (!anchor && !/^\d{1,32}$/.test(rowId)) continue;
      const link = anchor ? a : a.closest('a[href]') || a.querySelector('a[href]');
      let url;
      try { url = new URL(link ? link.href : site + "/chat/" + rowId); }
      catch { continue; }
      if (url.origin !== site || !route.test(url.pathname) || url.username || url.password ||
          rowId && route.exec(url.pathname)[1] !== rowId) continue;
      sample.recognized++;
      if (!chat && (account(url)!==account(location) || url.searchParams.has("authuser"))) {
        sample.otherAccount++;
        continue;
      }
      sample.mounted++;
      if (mode === "current" && route.exec(url.pathname)[1] !== route.exec(location.pathname)?.[1]) continue;
      const readTitle = !wanted && !diagnostic && (!mode || job || mode === "current");
      const label = readTitle && a.querySelector(doubao ?
        ':scope > span.flex-1,[data-testid="conversation-title"],.conversation-title' :
        '.conversation-title,[data-test-id="conversation-title"],[data-testid="conversation-title"]');
      const name = label && visible(label) ? label : doubao && a.querySelector('[data-sidebar-item-actions],button') ? null : a;
      add(url, readTitle ? name?.innerText : "", false);
      if (items.size >= limit) break;
      if ((!job && !wanted) || url.origin !== site || !route.test(url.pathname) || account(url) !== account(location)) continue;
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
  const report = reason => ({site, hasSidebar, reason, count:items.size,
    ...(diagnostic ? {sample} : {items:[...items.values()]})});
  if (!job && !openSidebar && !wanted) { scan(); return report("snapshot"); }

  // Do not click arbitrary "more" links, composer controls, or links
  // inside a message.
  // In Gemini's collapsed rail the list still exists, but it contains
  // placeholders instead of anchors. This can happen between two chats.
  // Use Gemini's own controls throughout discovery and navigation, just
  // as in signInStatus. Only the known rail may appear inside main.
  const rail = 'chat-app-side-nav-menu-button > side-nav-sparkle-button > button[data-test-id="side-nav-sparkle-button"][aria-expanded="false"]';
  const toggles = chat ? 'button[data-testid="open-sidebar-button"],button[aria-label="Open sidebar"],button[aria-label="打开边栏"]' :
    'button[data-test-id="side-nav-menu-button"][aria-expanded="false"],' + rail;
  const toggle = !doubao && [...document.querySelectorAll(toggles)].find(node => {
    if (!visible(node)) return false;
    if (chat) return !node.closest('main,form,[contenteditable="true"]') && node.ariaExpanded !== "true";
    return !node.form && !node.closest('form,[contenteditable],:disabled,[aria-disabled="true"],pre,code,message-content,.markdown') &&
      (!node.closest("main") || node.matches(rail));
  });
  if (toggle) toggle.click();
  if (!job && !wanted) { scan(); return report("snapshot"); }
  // A large sidebar can still be growing after two minutes. Keep going
  // while new links arrive, with both a stall and an overall bound.
  const until = Date.now() + 600000;
  let lastAdded = Date.now();
  let quiet = 0, previous = "", rechecked = false;
  let background = false, hiddenQuiet = 0, triedRecent = false;
  while (Date.now() < until) {
    const stop = globalThis.capsuleSiteLimit?.();
    if (stop) return {...stop,count:items.size};
    if (ambiguousAccount()) return {error:"page"};
    if (location.origin + location.pathname.replace(/\/$/, "") !== start) return;
    const before = items.size;
    const areas = scan();
    if (wanted && [...items.values()].some(item => item.url === wanted && !item.current)) return "found";
    if (items.size > before) lastAdded = Date.now();
    // Browsers may suspend bottom-of-list observers in an occluded window.
    // Keep polling and scrolling, but require fresh, visible evidence of
    // the end of the list. Stay within the collector's 35 s idle deadline.
    const resumed = background && !sample.background;
    if (background !== sample.background || items.size > before) {
      rechecked = false;
      hiddenQuiet = quiet = 0;
    }
    background = sample.background;
    if (Date.now() - lastAdded > 30000) return background ? {...report("stalled"),background:true} : report("stalled");
    if (items.size >= limit) return report("limit");
    const busy = [...document.querySelectorAll(':is(' + menu + ') :is([aria-busy="true"],[role="progressbar"],mat-progress-spinner)')]
      .some(node => node.checkVisibility({opacityProperty:true,visibilityProperty:true}));
    let moved = false;
    for (const area of areas) {
      const bottom = area.scrollHeight - area.clientHeight, top = area.scrollTop;
      // Don't chase Gemini's animated loading footer. Scrolling into it
      // on every frame can start the same last page over and over.
      if (!chat && busy && bottom - top <= 48) continue;
      if (top < bottom - 1) {
        // Overlap successive windows even if the site recycles the link nodes.
        area.scrollTo({top: Math.min(bottom, top + Math.max(1, area.clientHeight * 0.8)), behavior: "instant"});
        // A blocked scroll must not keep a Gemini lookup alive.
        if (!wanted || area.scrollTop > top) moved = true;
      }
    }
    if (wanted) {
      // After a virtualized Gemini list reaches its end the first links
      // may no longer be mounted. The caller allows one wrap per lookup.
      if (rewind && !busy && !moved && [...areas].some(el => el.scrollTop > 0)) {
        for (const el of areas) {
          const top = el.scrollTop;
          el.scrollTo({top:0,behavior:"instant"});
          if (el.scrollTop < top) moved = true;
        }
        return {moved,rewound:true,busy,count:items.size};
      }
      return {moved, busy, count:items.size};
    }
    const state = items.size + ":" + [...areas].map(el => el.scrollHeight).join(",");
    const still = !moved && !busy && state === previous;
    quiet = still && !background ? quiet + 1 : 0;
    hiddenQuiet = still && background ? hiddenQuiet + 1 : 0;
    // Some sidebars show no spinner while fetching the next page. Cross
    // the bottom threshold again after new links or a visibility change.
    const recheck = !!mode && !rechecked && (quiet >= 7 || hiddenQuiet >= 7 || resumed && still) &&
      hasSidebar && (areas.size > 0 || items.size >= 8);
    if (job && mode !== "safari" && !await chrome.runtime.sendMessage({type:"capsule-sidebar", job, count:items.size,
      ...(mode ? {sample:{...sample, busy, moved, quiet, recheck, areas:areas.size,
        scroll:[...areas].slice(0,3).map(el=>[Math.round(el.scrollTop),el.clientHeight,el.scrollHeight])}} : {})
    }).catch(() => false)) return;
    if (recheck) {
      rechecked = true;
      hiddenQuiet = quiet = 0;
      for (const el of areas) el.scrollTo({top:Math.max(0,el.scrollTop-el.clientHeight),behavior:"instant"});
    }
    if (doubao && background && job && hasSidebar && hiddenQuiet >= 4 && !triedRecent &&
        (rechecked || !areas.size && items.size < 8) && globalThis.capsuleDoubaoRecent) {
      triedRecent = true;
      const result = await globalThis.capsuleDoubaoRecent(items,start,job,diagnostic,limit);
      if (result?.error || result?.reason === "settled") return {...result,site,hasSidebar};
    }
    // The first effective request after resuming may only start on the
    // second crossing. Give that request its own loading window.
    const required = !hasSidebar || rechecked ? 12 : 7;
    if (ambiguousAccount()) return {error:"page"};
    if (quiet >= required && !document.hidden) return report(hasSidebar ? "settled" : "sidebar");
    previous = state;
    await new Promise(resolve => setTimeout(resolve, 400));
  }
  return report("limit");
}

// Injected independently, even if capture failed. Only count known markers.
// Never return HTML, text, URLs, identifiers, attributes or exception messages.
export function inspectLayout() {
  const count = selector => Array.from(document.querySelectorAll(selector)).filter(node =>
    !node.closest('[hidden],[inert],[aria-hidden="true"],nav,aside') &&
    node.checkVisibility({opacityProperty:true, visibilityProperty:true})).length;
  if (location.origin === "https://chatgpt.com") return {
    classic:count("[data-message-author-role]"), turns:count("[data-turn-key]"),
    prompts:count("[data-user-message-bubble]"), replies:count('[data-markdown-text-style="assistant-message"]'),
  };
  if (location.origin === "https://www.doubao.com") {
    // This function runs independently of listChats. Count the same saved
    // chats, including anchors in nav/aside and rows wrapping those anchors.
    const ids = new Set();
    const menu = '#flow_chat_sidebar,[data-testid="flow_chat_sidebar"],[data-testid="conversation-list-v2-visible"]';
    const omit = '[data-message-author-role],user-query,model-response,[hidden],[inert],[aria-hidden="true"],' +
      '[data-testid="archived-section-visible"],[data-testid="union_message"],[data-sidebar-item-actions],[contenteditable="true"]';
    for (const row of document.querySelectorAll(':is(' + menu + ') :is(a[href],[data-testid="conversation-list-v2-item"][data-conversation-id])')) {
      if (row.closest(omit) || !row.checkVisibility({opacityProperty:true,visibilityProperty:true})) continue;
      const rowId = row.closest('[data-conversation-id]')?.dataset.conversationId;
      const anchor = row instanceof HTMLAnchorElement;
      if (!anchor && !/^\d{1,32}$/.test(rowId)) continue;
      const link = anchor ? row : row.closest('a[href]') || row.querySelector('a[href]');
      if (!link) { ids.add(rowId); continue; }
      let url;
      try { url = new URL(link.href); } catch { continue; }
      const id = /^\/chat\/(?:bot\/chat\/)?(\d{1,32})\/?$/.exec(url.pathname)?.[1];
      if (id && (!rowId || id === rowId) && url.origin === location.origin && !url.username && !url.password &&
          !url.searchParams.has("authuser")) ids.add(id);
    }
    return {sidebar:ids.size, turns:count('[data-testid="union_message"]')};
  }
  if (location.origin === "https://gemini.google.com") return {
    prompts:count("user-query"), replies:count("model-response"),
    queries:count(".query-text"), answers:count("message-content"),
  };
}

export function layoutSummary(counts) {
  if (!counts) return "";
  return Object.entries(counts).map(([key,n]) => key + "=" + n).join(" · ");
}
