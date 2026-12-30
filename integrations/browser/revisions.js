// Inject only in the disposable work tab, while listing the sidebar. Watch
// the site's own list responses, never send requests or inspect their inputs.
// No text, titles, IDs or timestamps from this observer go to disk or History.
export function observeSidebar(site, key) {
  const chat = site === "https://chatgpt.com";
  if (location.origin !== site || !chat && site !== "https://gemini.google.com" ||
      new URL(location.href).searchParams.has("authuser")) return false;
  if (window[key]) return true;
  const account = /^\/u\/\d+\//.exec(location.pathname)?.[0];
  const revisions = new Map();
  let active = true;
  const original = window.fetch;
  function record(id, value) {
    if (typeof id !== "string" || !/^[\w-]{1,128}$/.test(id) || revisions.size >= 2000) return;
    revisions.set(id, revisions.has(id) && revisions.get(id) !== value ? null : value);
  }
  function parse(text) {
    if (chat) {
      const items = JSON.parse(text)?.items;
      if (!Array.isArray(items) || items.length > 2000) return;
      for (const row of items) {
        const time = row?.update_time;
        record(row?.id, typeof time === "string" && /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3,9}(Z|\+00:00)$/.test(time) &&
          Number.isFinite(Date.parse(time)) ? time : null);
      }
      return;
    }
    for (const line of text.split("\n")) {
      if (!line.startsWith("[[")) continue;
      for (const part of JSON.parse(line)) {
        if (part?.[0] !== "wrb.fr" || part[1] !== "MaZiqc" || typeof part[2] !== "string") continue;
        const lists = JSON.parse(part[2]);
        if (!Array.isArray(lists)) continue;
        for (const rows of lists) {
          if (!Array.isArray(rows) || rows.length > 2000) continue;
          for (const row of rows) {
            if (!Array.isArray(row) || typeof row[0] !== "string" || !/^c_[a-f0-9]{1,64}$/.test(row[0])) continue;
            // The sidebar activity stamp is distinct from the per-turn
            // clock. It is never used to date a message or cut off a scan.
            const stamp = row[5];
            const valid = Array.isArray(stamp) && stamp.length === 2 && Number.isInteger(stamp[0]) &&
              stamp[0] >= 946684800 && stamp[0] < 4102444800 && Number.isInteger(stamp[1]) &&
              stamp[1] >= 0 && stamp[1] < 1e9;
            record(row[0].slice(2),valid ? stamp[0]+"."+String(stamp[1]).padStart(9,"0") : null);
          }
        }
      }
    }
  }
  async function metadata(response) {
    if (!active || !response.ok || !response.url.startsWith(site + "/")) return;
    const url = new URL(response.url);
    if (chat ? url.pathname !== "/backend-api/conversations" :
        !url.pathname.endsWith("/batchexecute") || !url.searchParams.get("rpcids")?.split(",").includes("MaZiqc")) return;
    const reader = response.clone().body?.getReader();
    if (!reader) return;
    try {
      const decoder = new TextDecoder("utf-8",{fatal:true});
      let bytes = 0, text = "";
      while (active) {
        const {value,done} = await reader.read();
        if (!active) return;
        if (done) return parse(text + decoder.decode());
        bytes += value.byteLength;
        if (bytes > 4 * 1024 ** 2) return;
        text += decoder.decode(value,{stream:true});
      }
    } finally { reader.cancel().catch(() => {}); }
  }
  function observe() {
    const promise = Reflect.apply(original,this,arguments);
    promise.then(metadata).catch(() => {});
    return promise;
  }
  function stop(urls) {
    active = false;
    if (window.fetch === observe) window.fetch = original;
    clearTimeout(timer);
    window.removeEventListener("pagehide",stop);
    delete window[key];
    if (!Array.isArray(urls) || account !== /^\/u\/\d+\//.exec(location.pathname)?.[0] ||
        new URL(location.href).searchParams.has("authuser")) return;
    return urls.map(url => {
      const target = new URL(url);
      if (target.origin !== site || account !== /^\/u\/\d+\//.exec(target.pathname)?.[0]) return null;
      return revisions.get(target.pathname.split("/").pop()) || null;
    });
  }
  const timer = setTimeout(stop, 620000);
  window.addEventListener("pagehide",stop,{once:true});
  Object.defineProperty(window,key,{value:stop,configurable:true});
  window.fetch = observe;
  return true;
}

// The initial list can load before injection. Missing or ambiguous entries
// fall back to the normal reader. Never install this in a user's own tab.
export async function watchRevisions(tabId, site, scan) {
  const key = crypto.randomUUID();
  const main = (func,args) => chrome.scripting.executeScript({target:{tabId},world:"MAIN",
    injectImmediately:true,func,args}).then(frames=>frames[0]?.result).catch(()=>null);
  let result, done = false;
  const observe = (async () => {
    for (let i=0; i<80 && !done; i++) {
      if (await main(observeSidebar,[site,key])) break;
      await new Promise(resolve=>setTimeout(resolve,60));
    }
  })();
  try {
    result = await scan();
    return result;
  } finally {
    done = true;
    await observe;
    const items = result?.items || [];
    const values = await main((key,urls)=>window[key]?.(urls),[key,items.map(item=>item.url)]);
    if (Array.isArray(values) && values.length === items.length) {
      for (const [i,item] of items.entries()) if (typeof values[i] === "string") item.revision = values[i];
    }
  }
}
