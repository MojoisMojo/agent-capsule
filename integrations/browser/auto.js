import {bounded, deliveryQueue} from "./delivery.js";
import {claimReceiver} from "./receiver.js";
import {watchRevisions} from "./revisions.js";
import {sidebarLog, doubaoCounts} from "./sidebar-log.js";
import {installDoubaoSidebar} from "./doubao.js";
import {guarded, cooldown, pauseMessage} from "./limits.js";
import {sitePace, pacedRead, waitUntil} from "./pacing.js";
import {signInStatus} from "./sign-in.js";
import {visitGemini} from "./gemini.js";
import {probeChat, readChat, listChats, followChatLink, needsVerification, inspectLayout, layoutSummary} from "./capture.js";

import {field, text, siteName, services, controls, chosen, accessFor, updateRange} from "./controls.js";
import {scopeFilter, checkpointKey, checkpoint, commitCheckpoint, savePartial} from "./scope.js";

const [sourceId, nonce] = location.hash.slice(1).split(".");
const source = sourceId === "recall" ? 0 : Number(sourceId);
history.replaceState(null, "", location.pathname);
const existing = source ? await chrome.tabs.get(source).catch(() => null) : null;
// An unpacked installation can load the updated collector while Chrome
// still reports the previously registered manifest until extension reload.
const collectorVersion = await fetch(chrome.runtime.getURL("manifest.json"),{cache:"no-store"})
  .then(response=>response.json()).then(manifest=>manifest.version).catch(()=>chrome.runtime.getManifest().version);
const current = controls(existing);
text(document.querySelector("header small"), t => t("Local history", "本机历史") + " · v" + collectorVersion);
if (current) {
  const path = new URL(existing.url).pathname;
  const saved = current.id === "doubao-web" ? /^\/chat\/(?:bot\/chat\/)?\d{1,32}\/?$/ :
    current.id === "chatgpt" ? /^\/(?:g\/[\w-]+\/)?c\/[\w-]+\/?$/ :
    /^\/(?:u\/\d+\/)?(?:app(?:\/[\w-]+)?|gem\/[a-f0-9]{1,64}\/[\w-]+)\/?$/;
  if (saved.test(path)) current.home = current.site + path;
}
field("command").textContent = "cap setup --browser " + chrome.runtime.id;
const state = (...message) => text(field("state"), ...message);
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const native = data => chrome.runtime.sendNativeMessage("com.agentcapsule.history", data);
const fileURLs = [];
const maxIdleCooldown = 15000;
let active, granted = await chrome.permissions.getAll();

function warn(...message) {
  const p = document.createElement("p");
  text(p, ...message);
  field("warnings").append(p);
}

async function inject(tabId, func, args = []) {
  const [frame] = await chrome.scripting.executeScript({target:{tabId}, func, args});
  return frame?.result;
}

// Chrome can suspend scrolling and intersection observers in inactive
// tabs. Keep a single, visible working tab in its own unfocused window.
// An existing tab is used only after a separate, explicit choice.
async function closeTab(run) {
  const id = run.tab;
  run.tab = undefined;
  run.reading = undefined;
  if (id === undefined || id === run.userTab) return;
  await bounded(() => chrome.tabs.remove(id),new AbortController().signal,1500).catch(() => {});
}
chrome.tabs.onRemoved.addListener(id => {
  if (active?.waiting?.has(id)) stop();
  else if (active?.tab === id) {
    active.tab = undefined;
    stop();
  }
});
async function visit(run, url, read, fromSidebar = false) {
  const reuse = fromSidebar && run.tab !== undefined;
  if (run.tab === undefined) {
    const operation = run.operation;
    const win = await chrome.windows.create({url:"about:blank", type:"popup", focused:false, width:1120, height:780});
    if (run.stop || operation?.aborted) {
      await chrome.tabs.remove(win.tabs[0].id).catch(() => {});
      return;
    }
    run.tab = win.tabs[0].id;
    run.window = win.id;
  }
  if (run.stop) { await closeTab(run); return; }
  const id = run.tab;
  if (id === run.userTab && !reuse) return;
  if (fromSidebar && run.mode && url.startsWith("https://gemini.google.com/")) {
    // A replacement worker must start on the same account's sidebar.
    const sidebar = /^(https:\/\/gemini\.google\.com\/(?:u\/\d+\/)?)(?:app|gem\/[a-f0-9]{1,64})\/[a-f0-9]{1,64}$/.exec(url);
    if (!reuse && sidebar) await chrome.tabs.update(id,{url:sidebar[1]+"app"});
    return visitGemini(id,url,async (followed,clock) => {
      if (run.stop || run.tab !== id) return;
      if (!followed) await chrome.tabs.update(id,{url});
      if (!run.stop && run.tab === id) return read(id,clock);
    },() => !run.stop && run.tab === id, advances => {
      if (run.tab === id) run.progressTick?.(advances,"seek");
    });
  }
  const followed = reuse && await guarded(id, followChatLink, [url]).catch(() => false);
  if (followed?.error === "rateLimited") return followed;
  if (run.stop || run.tab !== id) return;
  // Never replace the user's page with a direct navigation.
  if (!followed && id === run.userTab) return {error:"page"};
  if (!followed) await chrome.tabs.update(id, {url});
  if (!run.stop && run.tab === id) return read(id);
}

const verificationNotice = t => t("Complete site verification in the work window. Collection will resume automatically.",
  "请在工作窗口完成网站验证，完成后会自动继续。");
async function verifying(run, id) {
  const waiting = await inject(id, needsVerification).catch(() => false);
  if (waiting && !run.verifying && !run.stop && run.tab === id) {
    state(verificationNotice);
    await chrome.windows.update(run.window, {focused:true});
  }
  if (!waiting && run.verifying) state(run.loading);
  run.verifying = waiting;
  return waiting;
}

chrome.runtime.onMessage.addListener((msg, sender, respond) => {
  const run = active;
  if (!run || (msg.job || msg.popupId) !== run.id || sender.tab?.id !== run.reading) return;
  if (msg.type === "capsule-sidebar" || msg.type === "capsule-progress") run.progressTick?.(msg.count);
  if (msg.type === "capsule-sidebar-page" && run.scanningDoubao) {
    run.progressTick?.(msg.pages,"pages");
    state(t => t("Checking the Doubao chat list · Page ","正在核对豆包会话列表 · 第 ") + msg.pages + t(""," 页"));
  }
  if (msg.type === "capsule-sidebar") {
    field("found").textContent = run.found + msg.count;
    run.log?.sample(msg.sample,msg.count);
    if (msg.sample?.background) {
      state("Keep the work window visible to load older chats.",
        "请让工作窗口保持可见，以便加载更早的会话。");
    } else state(t => run.loading(t) + " · " + msg.count + t(" chats found"," 个会话"));
  }
  if (msg.type === "capsule-progress") state(t => (run.expanding || run.loading)(t) + " · " + msg.count + t(" messages loaded", " 条已加载"));
  respond(!run.stop && run.tab === run.reading);
});

// Keep paging while counts grow. A hung browser call or a repeating page
// must not occupy the worker forever. Retire that tab before moving on.
async function pageTask(run, work, idleMs) {
  try {
    return await bounded((signal,refresh) => {
      run.operation = signal;
      const high = new Map();
      run.progressTick = (count,kind="messages") => {
        if (Number.isSafeInteger(count) && count > (high.get(kind) || 0)) {
          high.set(kind,count);
          refresh();
        }
      };
      // Verification and sidebar loading have their own deadlines. Only a
      // completed poll may renew the idle timeout while waiting for the user.
      return work(refresh);
    },run.controller.signal,idleMs);
  } catch (error) {
    await closeTab(run);
    if (error?.name === "TimeoutError") return {error:"loading",reason:"timeout"};
    return {error:"access"};
  } finally {
    run.progressTick = run.operation = undefined;
  }
}

function stop() {
  if (!active) return;
  active.stop = true;
  active.controller?.abort();
  field("stop").disabled = true;
  state("Stopping…", "正在停止…");
  closeTab(active);
  active.closing = closeWaitingTabs(active);
}
field("stop").onclick = stop;
window.addEventListener("pagehide", () => {
  stop();
  if (active?.borrowed.length) chrome.permissions.remove({origins:active.borrowed}).catch(() => {});
  for (const url of fileURLs) URL.revokeObjectURL(url);
});

async function chooseChatGPTTab(run, worker) {
  const tabs = (await chrome.tabs.query({url:"https://chatgpt.com/*"})).filter(tab =>
    tab.id !== worker && !tab.discarded && /^https:\/\/chatgpt\.com\/(?:(?:g\/[\w-]+\/)?c\/[\w-]+\/?)?$/.test(tab.url));
  const target = tabs.length === 1 && tabs[0];
  const ready = target && await inject(target.id,listChats,[null,null,false,null,"diagnose"]).catch(() => null);
  if (run.stop || run.tab !== worker) return;
  if (!ready?.hasSidebar) {
    state("Leave one signed-in ChatGPT tab with the sidebar open, then try again.",
      "请只保留一个已登录且展开侧栏的 ChatGPT 标签页，再点一次。");
    return;
  }
  run.userTab = run.reading = run.tab = target.id;
  run.window = target.windowId;
  run.verifying = false;
  field("existingTab").hidden = true;
  await chrome.tabs.remove(worker).catch(() => {});
  if (run.stop) return;
  await chrome.tabs.update(target.id,{active:true});
  await chrome.windows.update(run.window,{focused:true});
  state(run.loading);
  return target.id;
}

const account = path => /^\/u\/\d+\//.exec(path)?.[0];

async function discover(run, service, refresh, resume) {
  // Start Gemini at the account's sidebar so that even the currently
  // selected thread can supply its own activity metadata on navigation.
  const home = service.id === "gemini" ? service.home.replace(/\/(?:app|gem\/[a-f0-9]{1,64})\/[\w-]+\/?$/, "/app") : service.home;
  const scan = async id => {
    run.reading = id;
    const start = Date.now();
    let readySince = start, prompted = false, signedOut = false;
    const expected = account(new URL(service.home).pathname);
    const canChoose = !run.diagnose && service.id === "chatgpt";
    const mode = run.diagnose ? "diagnose" : "collect";
    if (canChoose) field("useTab").onclick = () => { run.requestTab = true; };
    while (!run.stop && Date.now() - start < (run.diagnose ? 30000 : 180000)) {
      await wait(500);
      if (run.stop || run.tab !== id) return;
      const tab = await chrome.tabs.get(id);
      const url = tab.url && new URL(tab.url);
      if (url && url.origin === service.site) {
        if (service.id === "gemini" && (url.searchParams.has("authuser") ||
            expected && account(url.pathname) !== expected)) return {error:"page"};
        if (await verifying(run, id)) {
          refresh();
          readySince = Date.now();
          if (!canChoose || run.userTab !== undefined) continue;
          field("existingTab").hidden = false;
          if (!run.requestTab) continue;
          run.requestTab = false;
          id = await chooseChatGPTTab(run, id) ?? id;
          continue;
        }
        field("existingTab").hidden = true;
        if (!run.diagnose) {
          const status = await guarded(id,signInStatus,[service.site]).catch(() => null);
          if (status?.error) return status;
          if (status?.reason === "login") {
            if (signedOut) return status;
            signedOut = true;
            continue;
          }
          signedOut = false;
        }
        // Gemini can mount its collapsed menu after the shell has loaded.
        const open = Date.now() - readySince > 1600 &&
          (!run.opened || service.id === "gemini" && Date.now() - run.opened > 3000);
        if (open) run.opened = Date.now();
        const visible = await guarded(id, listChats, [null, null, open, null, mode]).catch(() => null);
        if (visible?.error) return visible;
        if (visible?.site === service.site) run.log.sample(visible.sample,visible.count);
        if (visible?.site === service.site && visible.count) {
          run.scanningDoubao = service.id === "doubao-web";
          if (run.scanningDoubao) await inject(id,installDoubaoSidebar);
          run.loading = t => t("Scanning sidebar · ", "正在翻阅侧栏 · ") + siteName(service, t);
          state(run.loading);
          return guarded(id, listChats, [run.id, service.site + url.pathname.replace(/\/$/, ""),false,null,mode]);
        }
      }
      // A slow or empty sidebar is not evidence of a signed-out session.
      if (Date.now() - readySince > 8000 && !prompted) {
        prompted = true;
        state(t => t("Waiting for the sidebar · ", "正在等待侧栏加载 · ") + siteName(service, t));
        await chrome.windows.update(run.window, {focused:true});
      }
      if (prompted && !run.diagnose) refresh();
    }
    return {reason:run.verifying ? "verification" : "timeout"};
  };
  const inspect = id => run.diagnose || service.id === "doubao-web" || id === run.userTab ?
    scan(id) : watchRevisions(id,service.site,()=>scan(id));
  // Sign-in may have selected an account. Scan that very tab without
  // navigating back to the default account or reloading the page.
  return (resume ? inspect(run.tab) : visit(run,home,inspect)).finally(() => {
    field("existingTab").hidden = true;
    field("useTab").onclick = null;
    run.scanningDoubao = false;
    run.opened = false;
    run.verifying = false;
  });
}

async function readOne(run, item, refresh) {
  return visit(run, item.url, async (id,activityClock) => {
    run.reading = id;
    let previous, reason = "loading";
    let started = Date.now();
    const deadline = started + 180000;
    while (!run.stop && run.tab === id && Date.now() - started < 30000) {
      await wait(700);
      if (run.stop || run.tab !== id) return;
      // Unrelated resources can keep the tab loading long after the chat
      // is readable. Probe the document, validating its identity on each read.
      const result = await probeChat(id, item.url).catch(() => null);
      if (!result || result.error) {
        previous = undefined;
        if (result?.error === "size" || result?.error === "rateLimited") return result;
        if (result && await verifying(run, id)) {
          if (Date.now() >= deadline) return {error:"verification"};
          refresh?.(); // A single-tab diagnostic has no page idle timer.
          started = Date.now();
          continue;
        }
        if (run.mode) {
          const status = await inject(id,signInStatus,[new URL(item.url).origin]).catch(() => null);
          if (status?.reason === "login") return status;
        }
        const tab = await chrome.tabs.get(id);
        if (!result) reason = tab.status === "complete" ? "access" : "loading";
        else if (result.error === "page") {
          reason = "page";
          // A sidebar click can leave a fully loaded shell at the old
          // address while the site resolves the route. Keep checking the
          // exact destination, never accept a different chat.
          if (tab.status === "complete" && Date.now() - started >= 5600) return result;
        } else reason = result.error === "changing" ? "changing" : result.layout ? "layout" : "empty";
        continue;
      }
      if (run.verifying) {
        run.verifying = false;
        state(run.loading);
      }
      const snapshot = JSON.stringify(result);
      if (snapshot === previous) {
        if (run.expanding) state(run.expanding);
        if (result.ready) refresh?.();
        const expanded = await readChat(id, item.url, true, run.id,activityClock,true).catch(() => null);
        if (run.tab !== id || run.stop) return;
        if (result.ready || expanded?.messages || expanded?.error === "size" || expanded?.error === "rateLimited") return expanded;
        previous = undefined;
        reason = expanded?.error || "access";
      } else {
        reason = "changing";
        previous = snapshot;
      }
    }
    return {error:reason};
  }, true).finally(() => { run.verifying = false; });
}

// Report only fixed categories and counts. Browser exceptions can include
// the private URL, and the page can contain arbitrary account details.
function skipped(run, service, error) {
  run.missed++;
  const reasons = t => ({
    page:t("Redirected to a different chat or page", "网址已跳转，未能确认是同一会话"),
    access:t("The browser could not read the tab. Check site access", "浏览器无法读取页面，请检查网站授权"),
    loading:t("Page timed out. Check the collection window", "页面加载超时，请检查工作窗口"),
    verification:t("Site verification timed out. Retry after verification", "网站验证超时，请完成验证后重试"),
    gap:t("Incomplete chat left out of History. Could not join adjacent message groups", "前后两段消息未能衔接，未写入历史"),
    limit:t("Incomplete chat left out of History. Reached the scrolling or time limit", "前文加载达到滚动或时间上限，未写入历史"),
    layout:t("Found message containers but no supported text", "找到了消息区，但未识别出正文"),
    filtered:t("Messages returned without supported visible text. Skipped this chat", "已收到消息，未找到可识别的可见正文，已跳过此会话"),
    login:t("Sign-in required", "需要登录"),
    denied:t("Check Doubao access or verification before retrying", "请检查豆包的访问权限或验证提示后重试"),
    noRows:t("Doubao returned an empty message list", "豆包返回的消息列表为空"),
    timeout:t("The message request timed out", "请求消息超时"),
    fetch:t("The message request failed", "消息请求失败"),
    stream:t("The response was interrupted", "读取消息时连接中断"),
    aborted:t("The message request was cancelled", "消息请求被取消"),
    temporary:t("The service is temporarily unavailable", "服务暂时不可用"),
    encoding:t("Invalid text encoding in the response", "消息响应的文本编码异常"),
    json:t("Unexpected response format", "消息响应格式异常"),
    empty:t("No messages appeared. Check sign-in or site prompts", "未发现消息，请查看工作窗口是否需要登录或验证"),
    changing:t("Messages still changing. Try again later", "消息仍在变化，请稍后重试"),
    size:t("Chat exceeds the size limit", "会话过大，超过读取上限"),
  });
  const key = service.id + ":" + error;
  const failure = run.failures.get(key) || {service, error, count:0};
  failure.count++;
  run.failures.set(key,failure);
  text(field("failures"), t => {
    const messages = reasons(t);
    return [...run.failures.values()].map(({service,error,count}) =>
      siteName(service, t) + " · " + (messages[error] || messages.access) + " × " + count).join(" · ");
  });
  render(run);
}

function savePart(run, data, automatic, prefix = () => "") {
  const link = document.createElement("a");
  const blob = new Blob([JSON.stringify(data)], {type:"application/octet-stream"});
  link.href = URL.createObjectURL(blob);
  fileURLs.push(link.href);
  link.download = "capsule-chats-" + (++run.part) + ".capchat";
  text(link, t => prefix(t) + t("Save ", "保存 ") + link.download + " · " + data.chats.length + t(" chats", " 个会话"));
  field("files").append(link);
  if (automatic) link.click();
}

// A result can arrive after we have switched sites or selected more
// chats. Only checkpoint the revisions covered by this exact receipt.
function rememberBatch(run, {progress, items}) {
  const {key,point} = progress;
  try {
    const hashes = new Set(items.map(item => item.hash));
    const revisions = Object.fromEntries(Object.entries(point.revisions).filter(([,hash]) => hashes.has(hash)));
    if (savePartial(key,{at:point.at,revisions})) run.saved.add(key);
  } catch {
    if (!run.storageWarning) warn("Could not save resume progress. Some chats may reopen.",
      "未能保存续收进度，下次可能重新打开部分会话。");
    run.storageWarning = true;
  }
}

function imports(run) {
  const delivery = field("delivery");
  const update = () => {
    delivery.hidden = !run.writing && !run.pending;
    text(delivery, t => [
      run.writing && t("Saving in the background · ", "后台写入中 · ") + run.writing,
      run.pending && t("Not confirmed · ", "待确认 · ") + run.pending,
    ].filter(Boolean).join(" · "));
  };
  run.updateDelivery = update;
  update();
  const causes = t => ({
    busy:t("History is busy", "本机历史正忙"),
    timeout:t("No reply in time", "等待本机回执超时"),
    invalid:t("Invalid chat format. Collect it again", "会话格式异常，需重新收集"),
    connection:t("Local connection lost", "本机连接断开"),
    receipt:t("Incomplete receipt", "本机回执不完整"),
    rejected:t("Cap declined this batch", "本机未接受此批次"),
    backlog:t("Too many pending batches", "待写入批次过多"),
    stopped:t("Stopped", "已停止"),
  });
  return deliveryQueue({
    signal:run.controller.signal,
    send:(packet,signal) => run.receiver ? run.receiver.send(packet,signal) : native(packet),
    report:({progress},status) => run.log.delivery(progress.service.id,status),
    confirmed(batch,result) {
      run.imported += result.imported;
      run.duplicates += result.duplicates;
      run.changed += result.keptBoth;
      run.writing -= batch.items.length;
      rememberBatch(run,batch);
      text(field("receipt"), t => t("In Cap · ", "已写入 Cap · 新增 ") + run.imported +
        t(" new · ", " 个会话 · 重复 ") + run.duplicates + t(" duplicates · ", " · 保留变更版本 ") +
        run.changed + t(" changed versions kept", ""));
      update();
    },
    pending({progress,items},status) {
      const {service,key} = progress;
      run.unconfirmed.add(key);
      run.log.delivery(service.id,status,items.length);
      run.writing -= items.length;
      run.pending += items.length;
      update();
      savePart(run,packetOf(items),false,t => siteName(service, t) + " · " + causes(t)[status] + " · ");
    },
  });
}

function packetOf(items) {
  return {format:"capsule.browser.batch.v1", chats:items.map(item=>item.chat)};
}

function flush(run) {
  if (!run.chats.length) return;
  const batch = {items:run.chats, bytes:run.bytes, progress:run.progress};
  run.chats = [];
  run.bytes = 0;
  if (!run.direct) {
    savePart(run, packetOf(batch.items), !run.stop);
    text(field("receipt"), "Check Downloads. Use the links below if Chrome blocked a file.",
      "请查看下载目录。如果 Chrome 拦截了文件，可点下方链接保存。");
    return;
  }
  run.writing += batch.items.length;
  run.updateDelivery();
  run.imports.push(batch);
}

function render(run) {
  for (const key of ["found", "read", "messages", "missed"]) field(key).textContent = run[key];
  const {unchanged, outside, undated} = run;
  text(field("filtered"), t => (run.range === "year" ?
    t("Outside range ", "范围外 ") + outside + t(" · No date ", " 条 · 缺日期 ") + undated + t(" excluded", " 条，均已排除") +
    t(" · Unchanged chats ", " · 无变化的会话 ") + unchanged :
    run.range === "since" || unchanged ? t("Unchanged chats ", "无变化的会话 ") + unchanged : "") +
    (run.unopened ? t(" · Not reopened ", " · 其中免打开 ") + run.unopened : ""));
  field("bar").max = Math.max(run.found, 1);
  field("bar").value = run.read + run.unopened + run.missed;
}

// Count the visible sample before date filters or incremental deduplication.
// The import receipt separately counts the records that were actually saved.
function dateCoverage(run, service, total, dated, days, activity = 0) {
  if (!total && !run.receiver) return;
  const box = field("dates");
  const row = document.createElement("p");
  text(row, t => siteName(service, t) + (total ? t(" · Dated ", " · 有日期 ") + dated + " / " + total +
    (days ? t(" · Day only ", " · 仅精确到天 ") + days : "") +
    (activity ? t(" · Using the activity time of the exchange ", " · 按整轮活动时间归年 ") + activity : "") :
    t(" · No chats read", " · 未读取到会话")));
  box.append(row);
  if (total && dated === total) return;
  const note = document.createElement("small");
  text(note, t => !total ? "" : (total - dated) + t(" messages lack dates and cannot count toward a year.",
    " 条消息缺少日期，无法计入年度总结。"));
  if (service.id === "doubao-web") {
    if (total) box.append(note);
    return;
  }
  const link = document.createElement("a");
  const chat = service.id === "chatgpt";
  link.href = chat ? "https://chatgpt.com/#settings/DataControls" : "https://takeout.google.com/";
  link.rel = "noreferrer noopener";
  link.target = "_blank";
  text(link, t => chat ? t("Get dated chats from ChatGPT · Export data ↗", "从 ChatGPT 导出带日期的记录 ↗") :
    t("Google Takeout · My Activity → Gemini Apps ↗", "Google Takeout · 我的活动 → Gemini 应用 ↗"));
  const hint = document.createElement("small");
  text(hint, t => t("To import later, give your agent the ",
    "稍后可以把 ") + siteName(service, t) + t(" ZIP file.", " 的 ZIP 文件交给 Agent 导入。"));
  box.append(note,link,hint);
  run.missing.set(service,[note,link,hint]);
}

// Only the local CLI job can accept a ZIP. The user chooses the file and
// the service explicitly. No download or filesystem permission is needed.
function offerExports(run) {
  const box = document.createElement("div");
  box.id = "exports";
  const label = document.createElement("small");
  text(label, "Already have an official ZIP? Import all its chats for the chosen service on this device, up to 256 MiB.",
    "已有官方 ZIP？选择后会在本机导入该网站的全部导出聊天，文件上限 256 MiB。");
  const finish = document.createElement("button");
  finish.id = "finish";
  text(finish, "Done", "完成");
  const close = () => {
    clearTimeout(timer);
    box.remove();
    return run.receiver.close();
  };
  let timer = setTimeout(close, 300000);
  finish.onclick = close;
  const imports = run.range === "year" ? new Map() : run.missing;
  if (imports.size) box.append(label);
  for (const [service,help] of imports) {
    const input = document.createElement("input"), button = document.createElement("button");
    const result = document.createElement("small");
    input.type = "file";
    input.accept = ".zip";
    input.hidden = true;
    input.id = "zip-" + service.id;
    text(button, t => t("Import ZIP · ", "导入 ZIP · ") + siteName(service, t));
    button.onclick = () => input.click();
    input.onchange = async () => {
      const [file] = input.files;
      input.value = "";
      if (!file || button.disabled) return;
      if (!/\.zip$/i.test(file.name) || !file.size || file.size > 256 * 1024 ** 2) {
        text(result, "Choose a ZIP up to 256 MiB. Ask your agent to import larger files.",
          "请选择 256 MiB 以内的 ZIP。更大的文件可让 Agent 导入。");
        return;
      }
      clearTimeout(timer);
      for (const action of box.querySelectorAll("button")) action.disabled = true;
      text(result, "Importing locally…", "正在本机导入…");
      try {
        const data = await run.receiver.zip(service.id,file);
        if (!Number.isInteger(data.total)) throw new Error();
        text(result, t => siteName(service, t) + t(" · In History · Dated ", " · 本机历史 · 有日期 ") + data.dated + " / " + data.total +
          t(" · New chats ", " · 新增会话 ") + data.imported + t(" · Duplicates ", " · 重复 ") + data.duplicates);
        if (data.dated === data.total) {
          run.missing.delete(service);
          for (const node of [...help,button,input]) node.remove();
        }
        field("dates").append(result);
        if (!run.missing.size) {
          if (!field("warnings").childElementCount) state("Finished · All indexed messages dated", "收集结束 · 已入库消息均有日期");
          label.remove();
        }
      } catch {
        text(result, "Import not confirmed. Check the ZIP and service or ask your agent to retry.",
          "未能确认导入。请检查导出文件和网站，或让 Agent 重试。");
      } finally {
        for (const action of box.querySelectorAll("button")) action.disabled = false;
        if (box.isConnected) timer = setTimeout(close, 300000);
      }
    };
    box.append(button,input,result);
  }
  const note = document.createElement("small"), pack = document.createElement("button");
  if (run.pending) {
    const pending = document.createElement("small");
    text(pending, "The archive only includes chats already saved in History.",
      "历史包只包含已入库的会话，待补录的文件请另存。");
    box.append(pending);
  }
  const sites = services.filter(s => run.receiver.sites.includes(s.id));
  text(note, t => t("Transfer all local History for ", "打包本机历史中的全部 ") + sites.map(s => siteName(s, t)).join(" + ") +
    t(" · Private, unencrypted. Available for 5 minutes.", " 记录。文件未加密，请妥善保管。操作入口保留 5 分钟。"));
  pack.id = "pack";
  text(pack, "Save .hcapsule", "保存 .hcapsule");
  pack.onclick = async () => {
    clearTimeout(timer);
    for (const action of box.querySelectorAll("button")) action.disabled = true;
    text(pack, "Saving…", "正在保存…");
    try {
      const result = await run.receiver.pack();
      if (!result.file?.endsWith(".hcapsule") || !result.bytes) throw new Error();
      const saved = document.createElement("small"), path = document.createElement("code");
      text(saved, "Saved locally. Transfer privately and ask the agent on your other device to import it.",
        "已保存到本机。请安全传递文件，让另一台设备上的 Agent 导入。");
      path.textContent = result.file;
      field("dates").append(saved,path);
      await close();
    } catch {
      text(pack, "Retry .hcapsule", "重新保存 .hcapsule");
      text(note, "Save not confirmed. Check free space or ask your agent to export the collected chats.",
        "未能确认保存。请检查磁盘空间，或让 Agent 导出已收集的聊天。");
      for (const action of box.querySelectorAll("button")) action.disabled = false;
      timer = setTimeout(close, 300000);
    }
  };
  box.append(note,pack,finish);
  field("dates").append(box);
}

function offerLog(run) {
  const link = document.createElement("a");
  link.id = "sidebarLog";
  link.download = "capsule-sidebar.json";
  link.href = run.log.download();
  fileURLs.push(link.href);
  text(link, "Download log · counts and status only", "下载日志 · 仅含计数和状态");
  field("files").append(link);
  if (run.diagnose) link.click();
}

// Yield for sign-in or a cooldown. The iterator keeps the exact
// interrupted item, date filter and per-site totals in this page's memory.
async function* collect(run, service) {
  const label = field(service.id + "State");
  const pace = sitePace();
  let entry, result, resume = false;
  function* pauseSite(block) {
    entry.rateLimited = true;
    const until = !run.diagnose && pace.retry(service.id, block);
    if (until) {
      const retry = yield {until};
      if (retry) {
        delete entry.rateLimited;
        entry.retries = (entry.retries || 0) + 1;
        return true;
      }
      block = {until};
    }
    run.limited = true;
    text(label, "Paused by site","网站要求暂停");
    const notice = pauseMessage(service.id,block);
    warn(t => siteName(service, t) + " · " + notice(t));
  }
  while (!run.stop) {
    run.expanding = "";
    const finding = t => t("Finding chats…", "正在查找…");
    text(label, finding);
    run.loading = t => finding(t) + " · " + siteName(service, t);
    state(run.loading);
    field("bar").removeAttribute("value");
    entry = run.log.begin(service.id);
    result = cooldown(service.id) || await pageTask(run,refresh => discover(run,service,refresh,resume),35000);
    resume = false;
    if (service.id === "doubao-web" && Number.isSafeInteger(result?.pages)) {
      entry.recent = {pages:result.pages,excluded:result.excluded};
    }
    const limited = result?.error === "rateLimited";
    run.log.finish(run.stop ? "stopped" : limited ? "rateLimited" : result?.reason,result?.count);
    if (run.stop) return;
    if (!run.diagnose && result?.reason === "login") {
      yield result;
      resume = true;
      continue;
    }
    if (!limited) break;
    if (!(yield* pauseSite(result))) return;
  }
  if (run.diagnose) {
    const line = document.createElement("span");
    text(line, t => siteName(service, t) + " · " + entry.found + t(" chats found"," 个会话") +
      (entry.reason === "settled" ? "" : t(" · check incomplete"," · 未确认完整")) + "\n");
    field("report").append(line);
    return;
  }
  if (run.stop) return;
  if (result?.error === "access" || result?.error === "page") {
    text(label, "Could not confirm the chat list", "未能确认会话列表");
    warn(t => siteName(service, t) + t(" · Check the work window and retry.", " · 请检查工作窗口后重试。"));
    return;
  }
  if (result?.reason === "verification" || result?.reason === "timeout") {
    text(label, "Sidebar timed out", "侧栏加载超时");
    warn(t => siteName(service, t) + (result.reason === "verification" ?
      t(" · Site verification timed out.", " · 网站验证超时。") :
      t(" · No chats appeared. Check the sidebar or your connection.", " · 未加载到会话，请检查侧栏或网络连接。")));
    dateCoverage(run,service,0,0,0);
    return;
  }
  if (!result?.items?.length) {
    text(label, "No chats found", "未发现会话");
    warn(t => siteName(service, t) + t(" · No chats found in the sidebar.", " · 侧栏中未发现会话。"));
    dateCoverage(run,service,0,0,0);
    return;
  }
  if (entry.recent) {
    run.checkedRecent = true;
    const note = document.createElement("p");
    text(note, t => t("Doubao · Verified recent chat pages: ","豆包 · 已核对普通会话列表，页数 ") + entry.recent.pages +
      t(" · Excluded from the additional results: "," · 补充列表中已排除 ") + entry.recent.excluded);
    field("dates").append(note);
  }
  if (result.reason !== "settled") {
    const why = t => result.reason === "stalled" && result.background ?
      t("The work window is in the background. Keep it visible when retrying",
        "工作窗口在后台，侧栏可能未加载完整。重试时请让工作窗口保持可见") :
      result.reason === "stalled" ?
      t("No new sidebar links for 30 seconds", "侧栏 30 秒没有加载出新会话") :
      result.reason === "limit" ? t("Sidebar scan limit reached", "已达到侧栏扫描上限") :
        t("Sidebar not found", "未找到侧栏");
    warn(t => siteName(service, t) + " · " + why(t) + t(". Reading the chats found so far. Older chats may be missing.",
      "。将继续读取已发现的会话，较早的记录可能有遗漏。"));
  }
  const items = result.items;
  entry.openedAndRead = entry.unopened = entry.failed = 0;
  entry.withRevision = items.filter(item=>item.revision).length;
  let partialRead = false;
  const key = checkpointKey(service.id, run.mode, run.range);
  const previous = run.baseline.get(key);
  const partial = run.direct && checkpoint(key+".partial");
  const incremental = (previous || partial) && run.receiver && !run.receiver.range && run.range === "all";
  const full = run.range === "year" && run.direct ? checkpoint(checkpointKey(service.id,run.mode)) : null;
  const filter = scopeFilter(incremental ? "since" : run.range, run.at, previous, full, partial);
  const progress = run.progress = {key,point:filter.point,service};
  run.found += items.length;
  render(run);
  let consecutive = 0, total = 0, dated = 0, days = 0, activity = 0;
  for (const [i,item] of items.entries()) {
    if (run.stop) break;
    const position = (i + 1) + " / " + items.length;
    text(label, position);
    if (await filter.skip(item).catch(() => false)) {
      run.unchanged++;
      run.unopened++;
      entry.unopened++;
      render(run);
      continue;
    }
    // Three 12 s type probes, one 18 s transport retry and their backoffs.
    const idleMs = service.id === "doubao-web" ? 65000 : 20000;
    const read = () => pacedRead(service.id, pace, run.controller.signal,
      until => state(t => siteName(service, t) + t(" · Next chat after ", " · 下一条读取时间 ") + new Date(until).toLocaleTimeString()),
      () => { state(run.loading); return pageTask(run,refresh => readOne(run,item,refresh),idleMs); });
    let data;
    while (!run.stop) {
      run.loading = t => siteName(service, t) + " · " + t("Opening chat ", "正在打开会话 ") + position;
      run.expanding = t => siteName(service, t) + " · " + t("Loading earlier messages ", "正在加载会话前文 ") + position;
      data = await read();
      if (service.id === "gemini" && !run.stop && data?.error === "changing") {
        // A previous conversation can remain mounted after a route change.
        // Reopen the sidebar once in a clean worker. Never accept stale text.
        run.loading = t => t("Reopening Gemini · ", "正在重新打开 Gemini · ") + position;
        await closeTab(run);
        data = await read();
      }
      if (run.stop) break;
      if (data?.reason === "login" || data?.issue === "login") {
        entry.pending = items.length - i;
        entry.reason = "login";
        yield {reason:"login", document:data.document, account:account(new URL(item.url).pathname) || "/"};
        run.progress = progress;
        entry.reason = result.reason;
        // Never retry a previously discovered chat in another Gemini account.
        const tab = await chrome.tabs.get(run.tab);
        const url = tab.url && new URL(tab.url);
        if (url?.origin !== service.site || service.id === "gemini" &&
            (url.searchParams.has("authuser") || account(url.pathname) !== account(new URL(item.url).pathname))) {
          data = {error:"page",accountChanged:true};
          break;
        }
        continue;
      }
      if (data?.error !== "rateLimited") break;
      entry.pending = items.length - i;
      if (!(yield* pauseSite(data))) break;
      run.progress = progress;
    }
    if (run.stop || data?.error === "rateLimited") break;
    if (service.id === "doubao-web" && data) {
      entry.doubao = doubaoCounts(data,entry.doubao);
      if (data.coverage) {
        if (data.coverage.counts?.unreadableText) {
          partialRead = true;
          run.partial++;
        }
        delete data.coverage.trialType;
        delete data.coverage.counts;
      }
    }
    if (data?.messages && (!Array.isArray(data.messages) || !data.messages.length)) data = {error:"layout"};
    // A truncated snapshot would be treated as a new version of an
    // existing chat. Keep manual previews available, but never index it
    // automatically or advance the checkpoint for this site.
    const incomplete = ["gap","limit"].includes(data?.coverage?.reason);
    if (data?.messages && item.title) data.title = item.title;
    const size = data?.messages && data.client === service.id ? new Blob([JSON.stringify(data)]).size : 0;
    if (!size || size > 60 * 1024 ** 2 || (run.direct && incomplete)) {
      const reason = incomplete ? data.coverage.reason : size ? "size" : data?.error;
      const blocked = data?.issue === "login" || data?.issue === "denied";
      const issue = service.id === "doubao-web" && ["timeout","fetch","stream","aborted","temporary","encoding","json"].includes(data?.issue);
      skipped(run, service, blocked || issue ? data.issue : data?.issue === "empty" ? "noRows" : reason);
      entry.failed++;
      if (reason === "loading") entry.timeouts = (entry.timeouts || 0) + 1;
      if (reason === "gap" || reason === "layout") entry[reason] = (entry[reason] || 0) + 1;
      if (data?.error === "verification" || blocked || data?.accountChanged) break;
      if (!consecutive && run.tab !== undefined) {
        const counts = await bounded(() => inject(run.tab, inspectLayout),run.controller.signal,2000).catch(() => null);
        if (counts) text(field("diagnosis"), t => siteName(service, t) + " · " + layoutSummary(counts));
      }
      // A verified chat with a local gap is excluded individually. It
      // does not mean that the site or the next chat is unreachable.
      if (incomplete || service.id === "doubao-web" && reason === "filtered") consecutive = 0;
      else if (++consecutive === 3) {
        warn(t => siteName(service, t) + t(" · Stopped this site after 3 consecutive failures. Check the site before retrying.",
          " · 连续 3 次读取失败，已停止此网站。请检查网页后重试。"));
        break;
      }
      continue;
    }
    consecutive = 0;
    total += data.messages.length;
    for (const message of data.messages) {
      if (message?.postedAt || message?.postedOn) dated++;
      if (message?.postedOn) days++;
      if (message?.timeBasis === "activity") activity++;
    }
    if (run.bytes + size > 60 * 1024 ** 2) flush(run);
    let selected;
    try { selected = await filter.select(data,item); }
    catch {
      skipped(run,service,"layout");
      entry.failed++;
      continue;
    }
    if (run.stop) break;
    run.read++;
    entry.openedAndRead++;
    if (incomplete) { run.partial++; partialRead = true; }
    for (const name of ["unchanged","outside","undated"]) {
      run[name] += filter.counts[name];
      filter.counts[name] = 0;
    }
    if (!selected) { render(run); continue; }
    run.chats.push({chat:selected,hash:filter.point.hashes.at(-1)});
    run.bytes += size;
    run.messages += selected.messages.length;
    render(run);
    if (run.chats.length >= (run.direct ? 10 : 100)) flush(run);
  }
  const checked = entry.openedAndRead + entry.unopened;
  const untried = entry.pending = items.length - checked - entry.failed;
  if (untried > 0) warn(t => siteName(service, t) + " · " + untried + (entry.rateLimited ?
    t(" chats pending, including the interrupted chat.", " 个会话待收集，含中断的这一条。") :
    t(" chats not attempted.", " 个会话尚未尝试读取。")));
  if (total || !checked && !entry.rateLimited && !run.stop) dateCoverage(run,service,total,dated,days,activity);
  if (result.reason === "settled" && checked === items.length && !partialRead &&
      filter.point.hashes.length) {
    run.points.set(key, filter.point);
  }
  text(label, t => checked + " / " + items.length + t(" checked", " 已核对"));
}

function rememberPoints(run) {
  if (run.stop) return;
  for (const key of run.unconfirmed) run.points.delete(key);
  if ([...run.saved].some(key => !run.points.has(key))) {
    warn("Confirmed progress saved. Use the same range to resume.",
      "已记住确认写入的进度，下次请选择相同范围续收。");
  }
  if (!run.points.size) return;
  function commit() {
    field("saved").hidden = true;
    try {
      for (const [key, point] of run.points) commitCheckpoint(key, point);
      text(field("checkpoint"), "Full checkpoints saved for completed sites.", "已记住完整收集的网站进度。");
      updateRange(run.range !== "year");
    } catch {
      text(field("checkpoint"), "Could not save progress. Choose All chats next time.", "进度未保存，下次请选择全部会话。");
    }
  }
  // Chrome may block file downloads. Avoid asking for permission to
  // inspect all downloads, and never assume a link click means success.
  if (!run.direct && run.part) {
    field("saved").hidden = false;
    field("saved").onclick = commit;
  } else commit();
}

function closeWaitingTabs(run) {
  if (!run.waiting) return;
  const closing = Array.from(run.waiting.values(),closeTab);
  run.waiting.clear();
  return Promise.all(closing);
}

// Watch only the parked work tab. An OAuth redirect may temporarily leave
// our host permissions. The only interaction allowed here is expanding
// Gemini's collapsed sidebar on the returning account's chat home.
async function signedIn(run, task, {document:staleDocument, account:chatAccount}) {
  const {tab,service} = task;
  // Initial discovery may follow the user's account choice. A previously
  // listed chat pins its account, including the default "/" account.
  const expected = chatAccount || account(new URL(service.home).pathname) || null;
  while (!run.stop && run.waiting.has(tab)) {
    const ready = await bounded(async () => {
      const current = await chrome.tabs.get(tab);
      if (!current.url?.startsWith(service.site + "/")) return false;
      const status = await guarded(tab,signInStatus,[service.site,true,expected]);
      if (status?.error === "rateLimited") return true;
      // An API 401 can leave the old chat UI mounted. Require a login
      // transition or a new document before trusting that UI again.
      if (status?.reason === "login") staleDocument = undefined;
      if (!status?.document || status.document === staleDocument) return false;
      if (status.ready) return true;
      const list = await inject(tab,listChats,[null,null,false,null,"diagnose"]);
      return list?.site === service.site && list.hasSidebar;
    },run.controller.signal,3000).catch(() => false);
    if (ready) return task;
    await waitUntil(Date.now()+1500,run.controller.signal);
  }
}

async function waitForSignIn(run) {
  const tasks = [...run.waiting.values()];
  state(t => t("Waiting for sign-in · ", "等待登录 · ") + tasks.map(task=>siteName(task.service, t)).join(t(", ","、")));
  for (const item of tasks) field(item.service.id + "Pause").hidden = true;
  field("login").hidden = false;
  field("bar").removeAttribute("value");
  chrome.windows.update(tasks[0].window,{focused:true}).catch(() => {});
  run.receiver?.waitingForLogin(true);
  const task = await Promise.race(tasks.map(item=>item.ready));
  run.receiver?.waitingForLogin(false);
  for (const item of tasks) field(item.service.id + "Pause").hidden = false;
  field("login").hidden = true;
  if (run.stop) return;
  run.waiting.delete(task.tab);
  run.tab = task.tab;
  run.window = task.window;
  run.userTab = task.userTab;
  text(field(task.service.id + "Pause"), "");
  return task;
}

async function collectSites(run, selected) {
  const queue = selected.map(service => ({service, reader:collect(run,service), until:0}));
  const unfinished = new Set(selected);
  while ((queue.length || run.waiting.size) && !run.stop) {
    queue.sort((a,b) => a.until - b.until);
    const task = queue.shift() ?? await waitForSignIn(run);
    if (run.stop) break;
    const {service} = task;
    // Other runnable sites have already gone first. Finalize this site's
    // counts and preserve a long cooldown instead of idling on it.
    const retry = task.until - Date.now() <= maxIdleCooldown;
    if (task.until && retry) {
      state(t => siteName(service, t) + t(" · Cooling down", " · 等待网站恢复"));
      await waitUntil(task.until, run.controller.signal);
      if (run.stop) break;
      text(field(service.id + "Pause"), "");
    }
    let step;
    try {
      step = await task.reader.next(retry);
      if (step.value?.reason === "login" && !run.stop) {
        task.until = 0;
        task.tab = run.tab;
        task.userTab = run.userTab;
        task.window = run.window;
        run.waiting.set(task.tab,task);
        task.ready = signedIn(run,task,step.value);
        run.tab = run.reading = undefined;
        text(field(service.id + "Pause"), t => siteName(service, t) + t(" · Sign-in needed", " · 需要登录"));
      }
    } catch {
      // Unknown site failures must not discard a partial batch or prevent
      // the other site from running. Never claim a full checkpoint here.
      warn(t => siteName(service, t) + t(" · Page unavailable. Continuing with other sites.",
        " · 页面异常，已保留读到的会话，继续处理其他网站。"));
      step = {done:true};
      await closeTab(run);
    } finally {
      if (run.userTab !== undefined) {
        if (run.tab === run.userTab) run.tab = undefined;
        run.userTab = undefined;
      }
    }
    if (step.done && !run.stop) unfinished.delete(service);
    if (run.direct || !queue.length && run.waiting.size) flush(run);
    run.progress = null;
    if (step.value?.until) {
      task.until = step.value.until;
      const time = new Date(task.until).toLocaleTimeString();
      const paused = task.until - Date.now() > maxIdleCooldown;
      text(field(service.id + "Pause"), t => siteName(service, t) + (paused ?
        t(" · Paused until ", " · 暂停至 ") + time :
        t(" · Will resume after ", " · 将在 ") + time + t(" automatically.", " 后自动续收。")));
      queue.push(task);
    }
    // Do not carry a blocked page or another site's sidebar into a retry.
    if (!step.done || queue.some(item => item.until) || !queue.length && run.waiting.size) await closeTab(run);
  }
  if (run.stop) {
    for (const service of unfinished) {
      text(field(service.id + "State"), "Stopped", "已停止");
      warn(t => siteName(service, t) + t(" · Collection incomplete", " · 未收齐"));
    }
  }
}

async function start(launch, receiver) {
  const selected = chosen();
  if (!selected.length || active) return;
  const mode = field("destination").value, direct = mode === "import";
  const access = accessFor(direct && !receiver);
  const range = field("range").value;
  const baseline = new Map(selected.map(s => {
    const key = checkpointKey(s.id, mode, range);
    return [key, checkpoint(key)];
  }));
  const diagnose = !!receiver?.diagnose;
  const run = active = {id:crypto.randomUUID(), controller:new AbortController(), receiver, direct, mode, range, at:receiver?.collectedAt || Date.now(), baseline, points:new Map(),
    writing:0, pending:0, saved:new Set(), unconfirmed:new Set(),
    diagnose, log:sidebarLog(collectorVersion,diagnose?"diagnose":range),
    failures:new Map(), missing:new Map(), waiting:new Map(), borrowed:[], chats:[], bytes:0, part:0, unopened:0, unchanged:0, outside:0, undated:0,
    found:0, read:0, messages:0, missed:0, imported:0, duplicates:0, changed:0, partial:0};
  field("sources").disabled = true;
  for (const service of services) text(field(service.id + "State"), "");
  field("run").hidden = false;
  field("setup").open = false;
  field("saved").hidden = true;
  field("saved").onclick = null;
  text(field("checkpoint"), "");
  field("stop").disabled = field("stop").hidden = false;
  text(field("receipt"), "");
  field("delivery").hidden = true;
  field("warnings").replaceChildren();
  field("dates").replaceChildren();
  text(field("failures"), "");
  text(field("diagnosis"), "");
  field("files").replaceChildren();
  for (const url of fileURLs.splice(0)) URL.revokeObjectURL(url);
  render(run);
  if (diagnose) {
    document.querySelector(".numbers").hidden = field("bar").hidden = true;
    field("report").hidden = false;
    text(field("filtered"), "");
    text(field("stop"), "Stop and save log","停止并保存日志");
  }
  try {
    state("Checking permission…", "正在确认权限…");
    if (range === "since" && [...baseline.values()].some(point => !point)) {
      state("No previous collection. Choose a range.", "没有可用的收集进度，请重新选择范围。");
      updateRange();
      return;
    }
    const allowed = launch ? await chrome.permissions.contains(access) : await chrome.permissions.request(access);
    if (!allowed) {
      state("Access declined. Nothing collected.", "未授权，没有收集任何内容。");
      return;
    }
    run.borrowed = access.origins.filter(origin => launch ? launch.borrowed.includes(origin) : !granted.origins.includes(origin));
    if (run.stop) return;
    if (diagnose) {
      for (const service of selected) {
        if (run.stop) break;
        await collect(run,service).next();
      }
      state(t => run.stop ? t("Check stopped","检查已停止") : t("Sidebar check finished","侧栏检查结束"));
      text(field("receipt"), "Look for capsule-sidebar.json in Downloads. If missing, use the link below.",
        "请在下载目录查找 capsule-sidebar.json。若未自动下载，点下方链接保存。");
      return;
    }
    if (direct && !receiver) {
      const ready = await bounded(() => native({format:"capsule.browser.ping.v1"}),run.controller.signal,3000).catch(() => null);
      if (!ready?.ready) {
        field("setup").open = false;
        state("Ask your agent for a new web collection link or choose file mode.", "请让 Agent 生成网页收集链接，或选择自动打包带走。");
        return;
      }
    }
    // Only remember the user's explicit preference, never a chat URL,
    // title, account identifier or message body.
    if (receiver) {
      // Browser site grants are reusable for subsequent CLI selections.
      // Do not overwrite the toolbar's chosen destination or quick settings.
      run.borrowed = [];
    } else if (field("remember").checked) {
      for (const service of selected) {
        localStorage.setItem("capsule.quick." + service.site, direct ? "import" : "download");
        if (run.borrowed.includes(service.site + "/*")) localStorage.setItem("capsule.borrowed." + service.site, "1");
      }
      run.borrowed = [];
    } else {
      for (const service of selected) {
        localStorage.removeItem("capsule.quick." + service.site);
        if (localStorage.getItem("capsule.borrowed." + service.site)) {
          run.borrowed.push(service.site + "/*");
          localStorage.removeItem("capsule.borrowed." + service.site);
        }
      }
    }
    if (direct) run.imports = imports(run);
    await collectSites(run, selected);
    flush(run);
    if (direct) {
      if (!run.stop && run.imports.size) state("Finishing local imports…", "正在核对本机写入结果…");
      await run.imports.finish();
      if (run.pending) warn("Some imports could not be confirmed. Save the files below before leaving. They contain unencrypted chats. Import them with Cap later.",
        "部分会话尚未确认写入。离开前请保存下方文件，之后可用 Cap 补录。文件含未加密的聊天正文。");
    }
    render(run);
    rememberPoints(run);
    if (!run.stop && !run.limited && run.read + run.unopened < run.found && !run.missed) warn("Some chats remain unread.", "部分会话尚未读取。");
    if (run.missed || run.partial) warn("Skipped chats or missing earlier turns. Check individual previews.",
      "有会话跳过或前文未能加载完整。可用单条预览复核。");
    const stopped = t => run.imported || run.duplicates ? t("Stopped · Completed batches are kept", "已停止，已导入的批次保留") :
      t("Stopped", "已停止");
    state(t => run.stop ? stopped(t) :
      run.pending ? t("Collection finished · Check unsaved chats", "收集结束 · 部分会话待补录") :
      run.limited ? t("Site paused · Collection incomplete", "网站要求暂停，尚未收齐") :
      field("warnings").childElementCount ? t("Finished with gaps", "收集结束，存在缺口") :
      !run.messages && run.undated ? t("Some messages lack dates · No new dated messages", "部分消息缺少日期，没有新增的带日期消息") :
      !run.messages && run.unchanged ? t("Up to date · No changes", "已是最新，没有新增或变化") :
      !run.messages && run.range === "year" ? t("No dated messages in range.", "没有符合日期的消息。") :
      field("dates").querySelector("small") ? t("Finished · Some messages lack dates", "收集结束 · 部分消息缺少日期") :
      run.checkedRecent ? t("Finished · Doubao chat list checked","收集结束 · 已核对豆包普通会话列表") :
      !run.messages && run.range === "since" ? t("Up to date · No changes", "已是最新，没有新增或变化") :
      t("Finished · Visible chats only", "收集结束 · 仅限可见记录"));
  } catch {
    state("Collection interrupted. Check browser permissions.", "收集中断，请检查浏览器授权。");
  } finally {
    field("login").hidden = true;
    await (run.closing || closeWaitingTabs(run));
    for (const service of services) text(field(service.id + "Pause"), "");
    await closeTab(run);
    if (receiver) {
      // A diagnostic ticket cannot export, even if a site is paused.
      // Close it before announcing completion through the log download.
      if (!diagnose && !run.stop && (run.imported || run.duplicates || run.unopened || !run.pending && (run.read || run.missing.size || run.limited))) offerExports(run);
      else await receiver.close();
    }
    offerLog(run);
    if (run.borrowed.length) await chrome.permissions.remove({origins:run.borrowed}).catch(() => {});
    granted = await chrome.permissions.getAll();
    active = undefined;
    field("stop").hidden = true;
    field("sources").disabled = false;
  }
}
// Check one user-selected saved chat with the same working-window reader
// as collection. Never discover the sidebar, save a file or contact Cap.
async function checkPage(launch) {
  const run = active = {id:crypto.randomUUID(), borrowed:launch.borrowed, failures:new Map(),
    loading:t => t("Checking work window", "正在检查工作窗口"), messages:0, missed:0};
  field("sources").hidden = field("setup").hidden = true;
  document.querySelector("footer").hidden = true;
  text(document.querySelector("h1"), "Check this chat", "检查本条会话");
  text(document.querySelector("main > p"), "Keep the work window open. No chat will be saved.",
    "请保持工作窗口打开。只检查本条，不保存聊天。");
  field("run").hidden = false;
  field("bar").removeAttribute("value");
  field("bar").hidden = true;
  document.querySelector(".numbers").hidden = true;
  text(field("stop"), "Stop", "停止检查");
  const lines = [];
  function record(label, layout, data) {
    const rows = data?.messages || [];
    const user = rows.filter(row => row.role === "user").length;
    const reason = data?.coverage?.reason || data?.error || (rows.length ? "snapshot" : "access");
    lines.push(label + " · " + (layoutSummary(layout) || "unavailable"),
      "user=" + user + " · assistant=" + (rows.length - user) + " · dated=" +
      rows.filter(row => row.postedAt || row.postedOn).length + " · " + reason);
    if (current?.id === "doubao-web") {
      const details = layoutSummary(doubaoCounts(data));
      if (details) lines.push(details);
    }
    text(field("report"), t => "Capsule " + collectorVersion + " · " + siteName(current, t) + "\n" + lines.join("\n"));
    field("report").hidden = false;
  }
  try {
    const route = current?.id === "doubao-web" ? /^\/chat\/(?:bot\/chat\/)?\d{1,32}\/?$/ :
      current?.id === "chatgpt" ? /^\/(?:g\/[\w-]+\/)?c\/[\w-]+\/?$/ :
      /^\/(?:u\/\d+\/)?(?:app|gem\/[a-f0-9]{1,64})\/[\w-]+\/?$/;
    if (!current || current.id !== launch.client || !route.test(new URL(existing.url).pathname) ||
        new URL(existing.url).searchParams.has("authuser")) {
      state("Open a saved chat first.", "请先打开一条已经保存的会话。");
      return;
    }
    state("Checking current tab…", "检查当前页面…");
    const url = current.home.replace(/\/$/, "");
    const markers = id => inject(id, inspectLayout).catch(() => null);
    const layout = await markers(source);
    const here = await readChat(source, url, false, null, null, true).catch(() => null);
    record("Tab", layout, here);
    const block = here?.error === "rateLimited" ? here : cooldown(current.id);
    if (block) return state(pauseMessage(current.id,block));
    if (here?.issue === "login" || here?.issue === "denied")
      return state("Check sign-in or verification before retrying.", "请检查登录状态或网站验证提示后重试。");
    if (run.stop || here?.error === "page") {
      state("Check cancelled or tab changed.", "已取消或原页面发生跳转。");
      return;
    }
    state(run.loading);
    const copy = await readOne(run, {url}).catch(() => null);
    if (run.stop) {
      state("Check stopped.", "已停止检查。");
      return;
    }
    record("Window", await markers(run.tab), copy);
    if (copy?.error === "rateLimited") return state(pauseMessage(current.id,copy));
    if (!copy?.messages) {
      skipped(run, current, copy?.error);
      state("Work window could not read this chat.", "工作窗口未读到本条会话。");
    } else if (!here?.messages || copy.messages.length < here.messages.length || ["gap","limit"].includes(copy.coverage.reason)) {
      state("Check the counts. Some turns may be missing.", "两次读取存在差异或前文不完整，请核对数量。");
    } else {
      state("Both views read this chat. Check the counts.", "两个窗口都读到了本条会话，请核对数量。");
    }
  } finally {
    await closeTab(run);
    if (run.borrowed.length) await chrome.permissions.remove({origins:run.borrowed}).catch(() => {});
    field("stop").hidden = true;
    field("copy").hidden = field("report").hidden;
    field("copy").onclick = async () => {
      try {
        await navigator.clipboard.writeText(field("report").textContent);
        text(field("copy"), "Copied", "已复制");
      } catch {
        text(field("copy"), "Select and copy the counts above", "请选择上方计数手动复制");
      }
    };
    active = undefined;
  }
}

field("confirm").onclick = () => start();
field("sources").disabled = false;
// The toolbar grants only the chosen sites and launches this tab once.
// A restored or shared tab cannot repeat an import or a file download.
if (sourceId === "recall") {
  field("sources").hidden = field("setup").hidden = true;
  field("run").hidden = true;
  const info = document.querySelector("main > p");
  try {
    const receiver = await claimReceiver(nonce);
    for (const site of services) {
      field(site.id).checked = receiver.sites.includes(site.id);
      if (field(site.id).checked && receiver.empty?.includes(site.id)) {
        for (const range of ["all","year"]) {
          const key = checkpointKey(site.id,"import",range);
          localStorage.removeItem(key);
          localStorage.removeItem(key+".partial");
        }
      }
    }
    field("destination").value = "import";
    updateRange();
    if (receiver.range) { field("range").value = receiver.range; updateRange(false); }
    const access = accessFor(false);
    if (receiver.diagnose) {
      text(document.querySelector("h1"), "Check chat sidebars","检查聊天侧栏");
      text(document.querySelector("footer"), "The log stays on this device. No titles, chat text, URLs or account IDs.",
        "日志只保存在本机，不含标题、聊天正文、网址或账号标识。");
    }
    if (receiver.range === "year") {
      text(document.querySelector("footer"), "Undated messages are left out. Existing local History is kept.",
        "无日期的消息不会写入，已有的本机历史会保留。");
    }
    const scope = t => chosen().map(s => siteName(s, t)).join(" + ") + " · " + (receiver.diagnose ?
      t("Sidebar only. No chats opened or saved", "仅检查侧栏，不打开会话，不写入历史") : field("range").value === "year" ?
      t("Past year · Dated messages only", "近一年 · 仅有日期的消息") : field("range").value === "since" ?
      t("New and changed chats", "新增或有变化的会话") : t("All visible chats", "侧栏可见的全部会话"));
    const resume = async () => {
      field("authorize").hidden = true;
      text(info, t => scope(t) + t(". Keep this page and the collection window open.", "。请保持此页和收集窗口打开。"));
      await start({borrowed:[]}, receiver);
    };
    if (await chrome.permissions.contains(access)) await resume();
    else {
      const button = field("authorize");
      text(info, t => scope(t) + t(". Grant site access to start.", "。请授权访问所选网站，授权后自动开始。"));
      button.hidden = false;
      button.onclick = async () => {
        button.disabled = true;
        if (await chrome.permissions.request(access).catch(() => false)) await resume();
        else {
          button.hidden = true;
          text(info, "Access declined. Nothing collected.", "未授权，没有收集任何内容。");
          await receiver.close();
        }
      };
      // Installing in a second tab leaves this one behind the extension
      // manager. Only bring the paired permission prompt to the front.
      if (document.hidden) {
        const tab = await chrome.tabs.getCurrent().catch(() => null);
        if (tab?.id && !tab.active) await chrome.tabs.update(tab.id,{active:true}).catch(() => {});
      }
    }
  } catch {
    text(info, "Return to your chat and ask for a new web collection link.", "连接已过期，请回到刚才的聊天让 Agent 重新生成网页收集链接。");
  }
} else if (nonce) {
  const launch = JSON.parse(localStorage.getItem("capsule.launch") || "null");
  if (launch?.nonce === nonce) {
    localStorage.removeItem("capsule.launch");
    if (launch.source === source && Date.now() - launch.at < 15000) {
      if (launch.mode === "check") await checkPage(launch);
      else {
        for (const service of services) field(service.id).checked = launch.sites.includes(service.id);
        field("remember").checked = launch.remember;
        field("destination").value = launch.mode;
        updateRange();
        field("range").value = launch.range;
        await start(launch);
      }
    }
  }
}
