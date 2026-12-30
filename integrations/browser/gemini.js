import {listChats} from "./capture.js";
import {guarded} from "./limits.js";

// Only in the extension's disposable work tab, after a signed-in sidebar
// has loaded. Gemini renders turn IDs but often omits dates from HTML.
// Observe the normal sidebar load. Never send a request, read request
// arguments, or retain a response, prompt, reply or account information.
export function followGeminiLink(expected, clock) {
  const site = "https://gemini.google.com";
  const target = new URL(expected);
  const path = /^\/(?:u\/(\d+)\/)?(?:app|gem\/[a-f0-9]{1,64})(?:\/([a-f0-9]{1,64}))?\/?$/;
  const to = path.exec(target.pathname), from = path.exec(location.pathname);
  if (location.origin !== site || target.origin !== site || target.href !== site + target.pathname ||
      !to?.[2] || !from || to[1] !== from[1] || to[2] === from[2] ||
      new URL(location.href).searchParams.has("authuser")) return false;
  const menu = 'nav,aside,[role="navigation"],mat-sidenav,side-navigation-content';
  const link = [...document.querySelectorAll(':is(' + menu + ') a[href]')].find(a =>
    a instanceof HTMLAnchorElement && a.href.replace(/\/$/, "") === expected && (!a.target || a.target === "_self") &&
    !a.hasAttribute("download") && !a.hasAttribute("ping") &&
    !a.closest('[hidden],[inert],[aria-hidden="true"],user-query,model-response,[contenteditable="true"]') &&
    a.checkVisibility({opacityProperty:true,visibilityProperty:true}));
  if (!link) return false;

  const same = () => {
    const now = path.exec(location.pathname);
    return location.origin === site && now?.[2] === to[2] && now[1] === to[1] &&
      !new URL(location.href).searchParams.has("authuser");
  };
  const times = new Map();
  const original = window.fetch;
  let active = true;
  function stop() {
    active = false;
    if (window.fetch === observe) window.fetch = original;
    clearTimeout(timer);
    document.removeEventListener(clock, read);
    document.removeEventListener(clock + "-stop", stop);
    window.removeEventListener("pagehide", stop);
    times.clear();
  }
  function read({target:node}) {
    if (!active || !same() || !(node instanceof HTMLElement) || !node.matches("user-query,model-response") ||
        !node.checkVisibility() || !node.parentElement?.closest("infinite-scroller")) return;
    const id = node.parentElement.id, value = times.get(id);
    if (value && document.getElementById(id) === node.parentElement)
      node.dispatchEvent(new CustomEvent(clock + "-time", {detail:value}));
  }
  function parse(text) {
    const updates = [];
    for (const line of text.split("\n")) {
      if (!line.startsWith("[[")) continue;
      for (const part of JSON.parse(line)) {
        if (part?.[0] !== "wrb.fr" || part[1] !== "hNvQHb" || typeof part[2] !== "string") continue;
        const turns = JSON.parse(part[2])?.[0];
        if (!Array.isArray(turns) || turns.length > 10000) continue;
        for (const turn of turns) {
          const ids = turn?.[0], stamp = turn?.[4];
          if (!Array.isArray(ids) || ids[0] !== "c_" + to[2] || typeof ids[1] !== "string" ||
              !/^r_[a-f0-9]{1,64}$/.test(ids[1]) || !Array.isArray(stamp) || stamp.length !== 2) continue;
          const [seconds,nanos] = stamp;
          if (!Number.isInteger(seconds) || !Number.isInteger(nanos) || nanos < 0 || nanos >= 1e9 ||
              seconds < 946684800 || seconds >= 4102444800) continue;
          updates.push([ids[1].slice(2),new Date(seconds * 1000 + Math.floor(nanos / 1e6)).toISOString()]);
        }
      }
    }
    for (const [id,value] of updates) {
      if (times.size >= 10000 && !times.has(id)) break;
      times.set(id, times.has(id) && times.get(id) !== value ? null : value);
    }
  }
  async function metadata(response) {
    if (!active || !same() || !response.ok || !response.url.startsWith(site + "/")) return;
    const url = new URL(response.url);
    if (!url.pathname.endsWith("/batchexecute") || !url.searchParams.get("rpcids")?.split(",").includes("hNvQHb")) return;
    const reader = response.clone().body?.getReader();
    if (!reader) return;
    try {
      const decoder = new TextDecoder("utf-8",{fatal:true});
      let bytes = 0, text = "";
      while (active && same()) {
        const {value,done} = await reader.read();
        if (!active || !same()) return;
        if (done) return parse(text + decoder.decode());
        bytes += value.byteLength;
        if (bytes > 16 * 1024 ** 2) return;
        text += decoder.decode(value,{stream:true});
      }
    } finally { reader.cancel().catch(() => {}); }
  }
  function observe() {
    const promise = Reflect.apply(original,this,arguments);
    promise.then(metadata).catch(() => {});
    return promise;
  }
  const timer = setTimeout(stop,150000);
  document.addEventListener(clock,read);
  document.addEventListener(clock + "-stop",stop);
  window.addEventListener("pagehide",stop,{once:true});
  try {
    window.fetch = observe;
    link.click();
    return true;
  } catch { stop(); return false; }
}

// Always remove the per-chat observer, even on a failed or cancelled read.
export async function visitGemini(tabId, url, read, isActive, onProgress) {
  const target = {tabId}, key = crypto.randomUUID();
  if (isActive && /^https:\/\/gemini\.google\.com\/(?:u\/\d+\/)?(?:app|gem\/[a-f0-9]{1,64})\/[a-f0-9]{1,64}$/.test(url)) {
    let mostLinks = 0, advances = 0, stalled = 0, rewind = true;
    const end = Date.now() + 60000;
    while (isActive() && Date.now() < end) {
      const step = await guarded(tabId,listChats,[null,null,true,url,null,rewind]).catch(()=>null);
      if (step?.error) return step;
      if (step === "found") break;
      if (step?.rewound) rewind = false;
      // A virtual sidebar can replace all visible links without changing
      // their count. Report advances, not the size of the current window.
      if (step && (step.moved || step.count > mostLinks)) {
        mostLinks = Math.max(mostLinks, step.count);
        stalled = 0;
        onProgress?.(++advances);
      }
      else if (++stalled >= (step?.count ? 24 : 40)) break;
      await new Promise(resolve => setTimeout(resolve,step?.moved ? 120 : 350));
    }
    if (!isActive()) return;
  }
  // Client-side navigation may keep the outgoing transcript mounted.
  // The old identifiers stay in the isolated world, never in History.
  await chrome.scripting.executeScript({target,func:()=>{
    const old = [...document.querySelectorAll("user-query,model-response")].filter(n=>n.checkVisibility());
    globalThis.capsulePreviousGeminiNodes = new WeakSet(old);
    globalThis.capsulePreviousGemini = new Set(old.map(n=>n.parentElement?.id).filter(Boolean));
  }}).catch(()=>{});
  const followed = await chrome.scripting.executeScript({target,world:"MAIN",func:followGeminiLink,args:[url,key]})
    .then(frames => frames[0]?.result).catch(() => false);
  if (!followed) return read(false,null);
  try { return await read(true,key); }
  finally {
    await chrome.scripting.executeScript({target,func:name=>{document.dispatchEvent(new Event(name+"-stop"));},args:[key]}).catch(()=>{});
  }
}
