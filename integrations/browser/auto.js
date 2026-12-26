import {captureChat, listChats, inspectLayout, layoutSummary} from "./capture.js";

const field = id => document.getElementById(id);
const zh = chrome.i18n.getUILanguage().startsWith("zh");
const t = (en, cn) => zh ? cn : en;
document.documentElement.lang = t("en", "zh-CN");
if (zh) for (const el of document.querySelectorAll("[data-zh]")) el.textContent = el.dataset.zh;
const services = [
  {id:"chatgpt", name:"ChatGPT", site:"https://chatgpt.com", home:"https://chatgpt.com/"},
  {id:"gemini", name:"Gemini", site:"https://gemini.google.com", home:"https://gemini.google.com/app"},
];
const [sourceId, nonce] = location.hash.slice(1).split(".");
const source = Number(sourceId);
history.replaceState(null, "", location.pathname);
const existing = source ? await chrome.tabs.get(source).catch(() => null) : null;
const current = services.find(s => existing?.url?.startsWith(s.site + "/"));
if (current) {
  const path = new URL(existing.url).pathname;
  const saved = current.id === "chatgpt" ? /^\/(?:g\/[\w-]+\/)?c\/[\w-]+\/?$/ : /^\/(?:u\/\d+\/)?app(?:\/[\w-]+)?\/?$/;
  if (saved.test(path)) current.home = current.site + path;
}
for (const service of services) field(service.id).checked = !current || current === service;
field("command").textContent = "cap setup --browser " + chrome.runtime.id;
const state = value => field("state").textContent = value;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const native = data => chrome.runtime.sendNativeMessage("com.agentcapsule.history", data);
const fileURLs = [];
let active, granted = await chrome.permissions.getAll();

function warn(message) {
  const p = document.createElement("p");
  p.textContent = message;
  field("warnings").append(p);
}

async function inject(tabId, func, args = []) {
  const [frame] = await chrome.scripting.executeScript({target:{tabId}, func, args});
  return frame?.result;
}

// Chrome can suspend scrolling and intersection observers in inactive
// tabs. Keep a single, visible working tab in its own unfocused window.
// Never navigate a user's original tab or a tab handed off for sign-in.
async function closeTab(run) {
  const id = run.tab;
  run.tab = undefined;
  if (id === undefined || id === run.login) return;
  await chrome.tabs.remove(id).catch(() => {});
}
chrome.tabs.onRemoved.addListener(id => {
  if (active?.tab === id) {
    active.tab = undefined;
    stop();
  }
});
async function visit(run, url, read) {
  if (run.tab === undefined) {
    const win = await chrome.windows.create({url:"about:blank", type:"popup", focused:false, width:1120, height:780});
    run.tab = win.tabs[0].id;
    run.window = win.id;
  }
  if (run.stop) { await closeTab(run); return; }
  await chrome.tabs.update(run.tab, {url});
  return read(run.tab);
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  const run = active;
  if (!run || (msg.job || msg.popupId) !== run.id || sender.tab?.id !== run.reading) return;
  if (msg.type === "capsule-sidebar") field("found").textContent = run.found + msg.count;
  if (msg.type === "capsule-progress") field("messages").textContent = run.messages + msg.count;
  respond(!run.stop && (run.tab === run.reading || run.login === run.reading));
});

function stop() {
  if (!active) return;
  active.stop = true;
  field("stop").disabled = true;
  state(t("Stopping…", "正在停止…"));
  closeTab(active);
}
field("stop").onclick = stop;
window.addEventListener("pagehide", () => {
  stop();
  if (active?.borrowed.length) chrome.permissions.remove({origins:active.borrowed}).catch(() => {});
  for (const url of fileURLs) URL.revokeObjectURL(url);
});

async function discover(run, service) {
  return visit(run, service.home, async id => {
    run.reading = id;
    const start = Date.now();
    const account = path => /^\/u\/\d+\//.exec(path)?.[0];
    const expected = account(new URL(service.home).pathname);
    while (!run.stop && Date.now() - start < 180000) {
      await wait(500);
      const tab = await chrome.tabs.get(id);
      const url = tab.url && new URL(tab.url);
      if (url && url.origin === service.site) {
        if (expected && account(url.pathname) !== expected) return;
        const open = !run.opened && Date.now() - start > 1600;
        if (open) run.opened = true;
        const visible = await inject(id, listChats, [null, null, open]).catch(() => null);
        if (visible?.site === service.site && visible.items.length) {
          state(t("Scanning sidebar · ", "正在翻阅侧栏 · ") + service.name);
          return inject(id, listChats, [run.id, service.site + url.pathname.replace(/\/$/, "")]);
        }
      }
      if (Date.now() - start > 8000 && !run.login) {
        run.login = id;
        state(t("Sign in or open the sidebar in ", "请登录或展开侧栏，完成后自动继续 · ") + service.name);
        await chrome.windows.update(run.window, {focused:true});
      }
    }
  }).finally(() => {
    if (run.login) run.tab = undefined;
    run.login = undefined;
    run.opened = false;
  });
}

async function readOne(run, item) {
  return visit(run, item.url, async id => {
    run.reading = id;
    let previous, reason = "loading";
    const started = Date.now();
    while (!run.stop && run.tab === id && Date.now() - started < 30000) {
      await wait(700);
      if (run.stop || run.tab !== id) return;
      // Unrelated resources can keep the tab loading long after the chat
      // is readable. Probe the document, validating its identity on each read.
      const result = await inject(id, captureChat, [item.url]).catch(() => null);
      if (!result || result.error) {
        previous = undefined;
        if (result?.error === "size") return result;
        const tab = await chrome.tabs.get(id);
        if (!result) reason = tab.status === "complete" ? "access" : "loading";
        else if (result.error === "page") {
          reason = "page";
          if (tab.status === "complete" && Date.now() - started >= 2800) return result;
        } else reason = result.layout ? "layout" : "empty";
        continue;
      }
      const snapshot = JSON.stringify(result);
      if (snapshot === previous) {
        const expanded = await inject(id, captureChat, [item.url, true, run.id]).catch(() => null);
        if (run.tab !== id || run.stop) return;
        if (expanded?.messages || expanded?.error === "size") return expanded;
        previous = undefined;
        reason = expanded?.error || "access";
      } else {
        reason = "changing";
        previous = snapshot;
      }
    }
    return {error:reason};
  });
}

// Report only fixed categories and counts. Browser exceptions can include
// the private URL, and the page can contain arbitrary account details.
function skipped(run, service, error) {
  run.missed++;
  const reasons = {
    page:t("Redirected to a different chat or page", "网址已跳转，未能确认是同一会话"),
    access:t("Chrome could not read the tab. Check site access", "Chrome 无法读取页面，请检查网站授权"),
    loading:t("Page timed out. Check the collection window", "页面加载超时，请检查工作窗口"),
    layout:t("Found message containers but no supported text", "找到了消息区，但未识别出正文"),
    empty:t("No messages appeared. Check sign-in or site prompts", "未发现消息，请查看工作窗口是否需要登录或验证"),
    changing:t("Messages still changing. Try again later", "消息仍在变化，请稍后重试"),
    size:t("Chat exceeds the size limit", "会话过大，超过读取上限"),
  };
  const key = service.name + " · " + (reasons[error] || reasons.access);
  run.failures.set(key, (run.failures.get(key) || 0) + 1);
  field("failures").textContent = [...run.failures].map(([label,n]) => label + " × " + n).join(" · ");
  render(run);
}

function savePart(run, data, automatic) {
  const link = document.createElement("a");
  const blob = new Blob([JSON.stringify(data)], {type:"application/octet-stream"});
  link.href = URL.createObjectURL(blob);
  fileURLs.push(link.href);
  link.download = "capsule-chats-" + (++run.part) + ".capchat";
  link.textContent = t("Save ", "保存 ") + link.download + " · " + data.chats.length + t(" chats", " 个会话");
  field("files").append(link);
  if (automatic) link.click();
}

async function flush(run) {
  if (!run.chats.length) return;
  const packet = {format:"capsule.browser.batch.v1", chats:run.chats};
  run.chats = [];
  run.bytes = 0;
  if (!run.direct) {
    savePart(run, packet, true);
    field("receipt").textContent = t("Check Downloads. Use the links below if Chrome blocked a file.",
      "请查看下载目录。如果 Chrome 拦截了文件，可点下方链接保存。");
    return;
  }
  try {
    const result = await native(packet);
    if (!Number.isInteger(result?.imported)) throw new Error();
    run.imported += result.imported;
    run.duplicates += result.duplicates;
    run.changed += result.keptBoth;
    field("receipt").textContent = t("In Cap · ", "已写入 Cap · 新增 ") + run.imported +
      t(" new · ", " 个会话 · 重复 ") + run.duplicates + t(" duplicates · ", " · 保留变更版本 ") +
      run.changed + t(" changed versions kept", "");
  } catch {
    savePart(run, packet, false);
    run.failed = true;
    warn(t("Local import could not be confirmed. Save this part below.", "未能确认本批导入结果，可在下方保存这批会话。"));
  }
}

function render(run) {
  for (const key of ["found", "read", "messages", "missed"]) field(key).textContent = run[key];
  field("bar").max = Math.max(run.found, 1);
  field("bar").value = run.read + run.missed;
}

async function collect(run, service) {
  const label = field(service.id + "State");
  label.textContent = t("Finding chats…", "正在查找…");
  state(label.textContent + " · " + service.name);
  field("bar").removeAttribute("value");
  const result = await discover(run, service).catch(() => null);
  if (run.stop) return;
  if (!result?.items.length) {
    label.textContent = t("No chats found", "未发现会话");
    warn(service.name + t(" · Check sign-in and expand the sidebar.", " · 请检查登录状态和侧栏。"));
    return;
  }
  if (result.reason !== "settled") warn(service.name + t(" · Sidebar may be incomplete.", " · 未确认侧栏已加载完整。"));
  const items = result.items;
  const start = run.read;
  run.found += items.length;
  render(run);
  let consecutive = 0;
  for (const [i,item] of items.entries()) {
    if (run.stop || run.failed) break;
    label.textContent = (i + 1) + " / " + items.length;
    state(service.name + " · " + t("Loading earlier messages ", "正在加载会话前文 ") + label.textContent);
    const data = await readOne(run, item).catch(() => null);
    if (run.stop) break;
    const size = data?.messages ? new Blob([JSON.stringify(data)]).size : 0;
    if (!size || data.client !== service.id || size > 60 * 1024 ** 2) {
      skipped(run, service, size ? "size" : data?.error);
      if (!consecutive && run.tab !== undefined) {
        const counts = await inject(run.tab, inspectLayout).catch(() => null);
        if (counts) field("diagnosis").textContent = service.name + " · " + layoutSummary(counts);
      }
      if (++consecutive === 3) {
        warn(service.name + t(" · Stopped this site after 3 consecutive failures. Check the site before retrying.",
          " · 连续 3 次读取失败，已停止此网站。请检查网页后重试。"));
        break;
      }
      continue;
    }
    consecutive = 0;
    if (run.bytes + size > 60 * 1024 ** 2) {
      await flush(run);
      if (run.failed || run.stop) break;
    }
    run.chats.push(data);
    run.bytes += size;
    run.read++;
    run.messages += data.messages.length;
    run.dated += data.messages.filter(message => message.postedAt).length;
    if (["gap","limit"].includes(data.coverage?.reason)) run.partial++;
    render(run);
    if (run.chats.length >= (run.direct ? 10 : 100)) await flush(run);
  }
  label.textContent = (run.read - start) + " / " + items.length + t(" read", " 已读取");
}

async function start(direct, shortcut = false) {
  const chosen = services.filter(s => field(s.id).checked);
  if (!chosen.length || active) return;
  const origins = chosen.map(s => s.site + "/*");
  const run = active = {id:crypto.randomUUID(), direct, failures:new Map(), borrowed:[], chats:[], bytes:0, part:0,
    found:0, read:0, messages:0, dated:0, missed:0, imported:0, duplicates:0, changed:0, partial:0};
  field("sources").disabled = true;
  for (const service of services) field(service.id + "State").textContent = service.site.slice(8);
  field("run").hidden = false;
  field("stop").disabled = field("stop").hidden = false;
  field("receipt").textContent = "";
  field("warnings").replaceChildren();
  field("failures").replaceChildren();
  field("diagnosis").replaceChildren();
  field("files").replaceChildren();
  for (const url of fileURLs.splice(0)) URL.revokeObjectURL(url);
  render(run);
  try {
    state(t("Checking permission…", "正在确认权限…"));
    const access = {origins, permissions:direct ? ["nativeMessaging"] : []};
    const allowed = shortcut ? await chrome.permissions.contains(access) : await chrome.permissions.request(access);
    if (!allowed) {
      state(t("Access declined. Nothing collected.", "未授权，没有收集任何内容。"));
      return;
    }
    run.borrowed = origins.filter(origin => !granted.origins.includes(origin));
    if (run.stop) return;
    if (direct) {
      const ready = await native({format:"capsule.browser.ping.v1"}).catch(() => null);
      if (!ready?.ready) {
        field("setup").open = true;
        state(t("Connect Cap first or choose file mode.", "请先连接本机 Cap，或选择自动打包带走。"));
        return;
      }
    }
    // Only remember the user's explicit preference, never a chat URL,
    // title, account identifier or message body.
    if (field("remember").checked) {
      for (const service of chosen) {
        localStorage.setItem("capsule.quick." + service.site, direct ? "import" : "download");
        if (run.borrowed.includes(service.site + "/*")) localStorage.setItem("capsule.borrowed." + service.site, "1");
      }
      run.borrowed = [];
    } else {
      for (const service of chosen) {
        localStorage.removeItem("capsule.quick." + service.site);
        if (localStorage.getItem("capsule.borrowed." + service.site)) {
          run.borrowed.push(service.site + "/*");
          localStorage.removeItem("capsule.borrowed." + service.site);
        }
      }
    }
    for (const service of chosen) {
      if (run.stop || run.failed) break;
      await collect(run, service);
    }
    if (run.stop || run.failed) {
      if (run.chats.length) savePart(run, {format:"capsule.browser.batch.v1", chats:run.chats}, false);
    } else await flush(run);
    render(run);
    if (run.read) field("receipt").textContent += t(" · Dated messages ", " · 有发言日期的消息 ") + run.dated + " / " + run.messages;
    if (!run.stop && run.read < run.found && !run.missed) warn(t("Some chats remain unread.", "部分会话尚未读取。"));
    if (run.missed || run.partial) warn(t("Skipped chats or missing earlier turns. Check individual previews.",
      "有会话跳过或前文未能加载完整。可用单条预览复核。"));
    state(run.stop ? t("Stopped · Completed batches are kept", "已停止，已导入的批次保留") :
      run.failed ? t("Import interrupted", "导入中断") :
      field("warnings").childElementCount ? t("Finished with gaps", "收集结束，存在缺口") :
      t("Finished · Visible chats only", "收集结束 · 仅限可见记录"));
  } catch {
    state(t("Collection interrupted. Check Chrome permissions.", "收集中断，请检查 Chrome 授权。"));
  } finally {
    await closeTab(run);
    if (run.borrowed.length) await chrome.permissions.remove({origins:run.borrowed}).catch(() => {});
    granted = await chrome.permissions.getAll();
    active = undefined;
    field("stop").hidden = true;
    field("sources").disabled = false;
  }
}
field("import").onclick = () => start(true);
field("download").onclick = () => start(false);
function selection() {
  field("remember").checked = services.filter(s => field(s.id).checked).every(s => localStorage.getItem("capsule.quick." + s.site));
  field("import").disabled = field("download").disabled = !services.some(s => field(s.id).checked);
}
field("sources").onchange = event => { if (event.target !== field("remember")) selection(); };
selection();
field("sources").disabled = false;
if (nonce && current) {
  const launch = JSON.parse(localStorage.getItem("capsule.launch") || "null");
  if (launch?.nonce === nonce) {
    localStorage.removeItem("capsule.launch");
    if (launch.site === current.site && launch.source === source && Date.now() - launch.at < 15000 &&
        launch.mode === localStorage.getItem("capsule.quick." + current.site)) {
      await start(launch.mode === "import", true);
    }
  }
}
