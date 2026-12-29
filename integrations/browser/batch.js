import {probeChat, readChat, listChats} from "./capture.js";
import {guarded, cooldown, limitNotice} from "./limits.js";
import {sitePace, pacedRead, waitUntil} from "./pacing.js";
import {services,t} from "./controls.js";

const field = id => document.getElementById(id);
const sourceId = Number(location.hash.slice(1));
const status = text => field("status").textContent = text;
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
let stopped = false, temporary, borrowed, controller;

async function closeTemporary() {
  if (temporary === undefined) return;
  const tabId = temporary;
  temporary = undefined;
  await chrome.tabs.remove(tabId).catch(() => {});
}

async function release() {
  if (!borrowed) return;
  const access = borrowed;
  borrowed = undefined;
  await chrome.permissions.remove(access).catch(() => {});
}

function stop() {
  stopped = true;
  controller?.abort();
}

window.addEventListener("pagehide", () => {
  stop();
  closeTemporary();
  release();
});

async function readSelection(item) {
  if (item.current) return readChat(sourceId, item.url);
  const tab = await chrome.tabs.create({url: item.url, active: false});
  temporary = tab.id;
  try {
    // Give client-rendered messages time to arrive. Require two matching
    // snapshots at the chosen URL. A redirect is never another selection.
    let previous;
    const until = Date.now() + 20000;
    while (!stopped && Date.now() < until) {
      await wait(800);
      if (stopped) break;
      const state = await chrome.tabs.get(tab.id);
      if (state.active) {
        temporary = undefined; // The user took over this tab.
        return;
      }
      if (state.status !== "complete") continue;
      const data = await probeChat(tab.id, item.url);
      if (data?.error === "rateLimited") return data;
      if (!data || data.error === "page" || data.error === "size") return;
      if (data.error) { previous = undefined; continue; }
      const snapshot = JSON.stringify(data);
      // Wait for older turns before the finally block closes this tab.
      if (previous === snapshot) return await readChat(tab.id, item.url);
      previous = snapshot;
    }
  } finally {
    await closeTemporary();
  }
}

function resetPreview() {
  field("send").onsubmit = null;
  field("receipt").textContent = "";
  field("code").value = "";
  const save = field("save");
  if (save.href) URL.revokeObjectURL(save.href);
  save.removeAttribute("href");
  field("result").hidden = true;
  field("previews").replaceChildren();
}

async function sendPreview(file) {
  const input = field("code");
  const match = /^([1-9]\d{3,4})\.([\w-]{32})$/.exec(input.value.trim());
  input.value = "";
  const receipt = field("receipt");
  if (!match || +match[1] < 1024 || +match[1] > 65535) {
    receipt.textContent = "Paste the complete code from cap recall --web.";
    return;
  }
  const [, port, secret] = match;
  const base = "http://127.0.0.1:" + port;
  const options = {credentials: "omit", redirect: "error", cache: "no-store"};
  receipt.textContent = "Checking local Capsule…";
  const button = field("send").querySelector("button");
  button.disabled = field("selection").disabled = true;
  try {
    const pair = await fetch(base + "/pair", {...options, signal: AbortSignal.timeout(5000)});
    const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
    const proof = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2, "0")).join("");
    if (!pair.ok || (await pair.json()).proof !== proof) throw new Error();
    receipt.textContent = "Importing…";
    const response = await fetch(base + "/import", {
      ...options, signal: AbortSignal.timeout(120000), method: "POST", body: file, headers: {"x-capsule-web": secret},
    });
    if (!response.ok) throw new Error();
    const {imported, messages, duplicates, conflicts, keptBoth} = await response.json();
    receipt.textContent = imported + " imported · " + messages + " messages · " + duplicates + " duplicates · " +
      conflicts + " conflicts · " + keptBoth + " kept both";
  } catch {
    receipt.textContent = "Check your terminal. If needed, run cap recall --web again or save the file below.";
  } finally {
    button.disabled = field("selection").disabled = false;
  }
}

function preview(title, data) {
  const item = document.createElement("details");
  const summary = document.createElement("summary");
  summary.textContent = title + " · " + data.messages.length + " messages";
  if (["gap", "limit"].includes(data.coverage?.reason)) summary.textContent += " · check for missing turns";
  item.append(summary);
  item.ontoggle = () => {
    item.replaceChildren(summary);
    if (!item.open) return;
    for (const {role, text} of data.messages) {
      const entry = document.createElement("article");
      const author = document.createElement("strong");
      author.textContent = role === "user" ? "You" : "Assistant";
      entry.append(author, text);
      item.append(entry);
    }
  };
  field("previews").append(item);
}

async function collect(site, client, chosen) {
  stopped = false;
  controller = new AbortController();
  const pace = sitePace();
  resetPreview();
  field("selection").disabled = true;
  field("stop").hidden = false;
  try {
    if (chosen.some(item => !item.current)) {
      const access = {origins: [site + "/*"]};
      if (!await chrome.permissions.contains(access)) {
        if (!await chrome.permissions.request(access)) {
          status("Site access declined. You can still save the current chat.");
          return;
        }
        borrowed = access;
      }
    }
    const chats = [];
    let notice = "";
    let bytes = 0, skipped = 0;
    for (const item of chosen) {
      if (stopped) break;
      let data;
      while (!stopped) {
        data = await pacedRead(client, pace, controller.signal,
          next => status(t("Next chat after ", "下一条读取时间 ") + new Date(next).toLocaleTimeString()),
          () => {
            status("Reading " + (chats.length + skipped + 1) + " of " + chosen.length + "…");
            return readSelection(item);
          });
        if (stopped || data?.error !== "rateLimited") break;
        const until = pace.retry(client, data);
        if (!until) break;
        status(t("Site paused. Resuming after ", "网站限流，将在此时间后自动继续 ") + new Date(until).toLocaleTimeString());
        await waitUntil(until, controller.signal);
      }
      if (stopped) break;
      if (data?.error === "rateLimited") { notice = limitNotice(client,data,t); break; }
      if (data?.issue === "login" || data?.issue === "denied") {
        notice = t("Check sign-in or verification before retrying.", "请检查登录状态或网站验证提示后重试。");
        break;
      }
      if (!data?.messages) { skipped++; continue; }
      if (item.title) data.title = item.title;
      const size = new Blob([JSON.stringify(data)]).size;
      if (bytes + size > 64 * 1024 * 1024 - 1024) { skipped++; continue; }
      bytes += size;
      chats.push(data);
      preview(item.label, data);
    }
    const unread = chosen.length - chats.length - skipped;
    status(chats.length + " ready · " + skipped + " skipped · " + unread + " unread" +
      (notice ? ". " + notice : skipped ? ". Try skipped chats individually after they finish loading." : ""));
    if (!chats.length) return;
    const file = new Blob([JSON.stringify({format: "capsule.browser.batch.v1", chats})], {type: "application/octet-stream"});
    const save = field("save");
    save.download = "chats.capchat";
    save.href = URL.createObjectURL(file);
    field("send").onsubmit = event => {
      event.preventDefault();
      sendPreview(file);
    };
    field("result").hidden = false;
  } finally {
    await release();
    field("selection").disabled = false;
    field("stop").hidden = true;
  }
}

async function choose() {
  const {url} = await chrome.tabs.get(sourceId);
  const service = services.find(s => url?.startsWith(s.site + "/"));
  if (!service) return status("Open a supported chat first.");
  const client = service.id;
  const result = cooldown(client) || await guarded(sourceId, listChats);
  if (result?.error === "rateLimited") return status(limitNotice(client,result,t));
  if (result?.site !== service.site) return status("The selected tab has changed.");
  const {site, items} = result;
  if (!items.length) return status("No chats found. Open a saved chat and expand the sidebar first.");
  field("title").textContent = "Choose " + service.name + " chats";
  const all = field("all");
  for (const [i, item] of items.entries()) {
    const label = document.createElement("label");
    item.box = document.createElement("input");
    item.box.type = "checkbox";
    item.label = item.title || "Chat " + (i + 1);
    label.append(item.box, (item.current ? "Current · " : "") + item.label);
    field("choices").append(label);
  }
  const selected = () => items.filter(item => item.box.checked);
  field("selection").onchange = event => {
    resetPreview();
    status("");
    if (event.target === all) for (const {box} of items) box.checked = all.checked;
    const count = selected().length;
    all.checked = count === items.length;
    all.indeterminate = count > 0 && !all.checked;
    field("read").disabled = count === 0;
    field("read").textContent = "Preview selected (" + count + ")";
  };
  field("stop").onclick = stop;
  field("read").onclick = () => collect(site, client, selected()).catch(() => status("Unable to read chats. Check Chrome site access."));
  field("selection").hidden = false;
  status("");
}

choose().catch(() => status("Return to the chat, then open Capsule again."));
