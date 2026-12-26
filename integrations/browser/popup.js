import {captureChat} from "./capture.js";

const field = id => document.getElementById(id);
const zh = chrome.i18n.getUILanguage().startsWith("zh");
const t = (en, cn) => zh ? cn : en;
field("automatic").textContent = t("Collect chats automatically →", "自动收集聊天记录 →");
field("automaticInfo").textContent = t("ChatGPT and Gemini · Continue in a separate tab", "ChatGPT 和 Gemini · 独立页面运行，不用保持弹窗打开");
field("automatic").onclick = async () => {
  const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
  const source = /^https:\/\/(chatgpt\.com|gemini\.google\.com)\//.test(tab?.url) ? tab.id : "";
  await chrome.tabs.create({url: chrome.runtime.getURL("auto.html#" + source)});
};
// The shortcut always states its scope and destination. A fresh click
// hands off to one control tab. Restoring or reloading it cannot start a job.
async function shortcut() {
  const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
  if (!tab?.url) return;
  const site = new URL(tab.url).origin;
  const client = site === "https://chatgpt.com" ? "ChatGPT" : site === "https://gemini.google.com" ? "Gemini" : null;
  if (!client) return;
  const mode = localStorage.getItem("capsule.quick." + site);
  if (mode !== "import" && mode !== "download") return;
  const direct = mode === "import";
  if (!await chrome.permissions.contains({origins:[site + "/*"],permissions:direct ? ["nativeMessaging"] : []})) return;
  const quick = field("quick");
  quick.hidden = false;
  quick.textContent = direct ? t("Import " + client + " sidebar to Cap", "一键导入 " + client + " 侧栏到 Cap") :
    t("Download " + client + " sidebar chats", "一键打包 " + client + " 侧栏会话");
  field("automatic").textContent = t("Choose sources and destination", "选择来源和保存方式");
  quick.onclick = async () => {
    quick.disabled = true;
    const nonce = crypto.randomUUID();
    localStorage.setItem("capsule.launch", JSON.stringify({nonce, site, mode, source:tab.id, at:Date.now()}));
    await chrome.tabs.create({url:chrome.runtime.getURL("auto.html#" + tab.id + "." + nonce)});
  };
}
shortcut().catch(() => {});
const errors = {
  page: t("Open a saved conversation on chatgpt.com or gemini.google.com and try again.", "请在 ChatGPT 或 Gemini 已保存的会话中重新打开扩展。"),
  empty: t("Wait for the chat to finish loading and try again.", "尚未读到消息，请等页面加载完后再试。"),
  size: t("This chat exceeds the preview limit. Use an account export.", "对话已超出预览上限，请使用账号导出。"),
};
const count = n => t(n + " messages", n + " 条消息");
const earlier = field("earlier");
earlier.textContent = t("Retry loading earlier messages", "重新加载前文");
field("choose").textContent = t("Choose chats from the sidebar…", "从侧栏选择多条会话…");
field("save").textContent = t("Save chat", "保存对话");
field("privacy").textContent = t("Text only. Some dates may be missing. The file is unencrypted.", "仅保存正文，可能没有发言日期。文件是明文，请妥善保管。");

function show(data) {
  const client = data.client === "chatgpt" ? "ChatGPT" : "Gemini";
  field("title").textContent = client + " · " + count(data.messages.length);
  const {initial, reason} = data.coverage;
  const added = data.messages.length - initial;
  const prompts = data.messages.filter(message => message.role === "user").length;
  const replies = data.messages.length - prompts;
  const prefix = t(prompts + " prompts · " + replies + " replies · " + added + " earlier messages added. ",
    prompts + " 条提问 · " + replies + " 条回复 · 向前补到 " + added + " 条。");
  field("status").textContent = prefix + (reason === "settled" || reason === "no-scroll"
    ? t("No more messages appeared. Check the first and last messages.", "页面暂未加载更多，请核对第一句和最后一句。")
    : t("Could not confirm the beginning. This preview may be incomplete.", "无法确认已到开头，可能缺少前文。可以手动向上翻后重试。"));
  const list = field("preview");
  list.replaceChildren();
  for (const {role, text} of data.messages) {
    const entry = document.createElement("article");
    const author = document.createElement("strong");
    author.textContent = role === "user" ? t("You", "你") : client;
    entry.append(author, text);
    list.append(entry);
  }
  list.scrollTop = 0;
  const save = field("save");
  const blob = new Blob([JSON.stringify(data)], {type: "application/octet-stream"});
  if (save.href) URL.revokeObjectURL(save.href);
  save.download = data.client + ".capchat";
  save.href = URL.createObjectURL(blob);
  for (const element of [earlier, save, list, field("privacy"), field("guide")]) element.hidden = false;
}

async function preview() {
  const [tab] = await chrome.tabs.query({active: true, currentWindow: true});
  if (/^https:\/\/(chatgpt\.com|gemini\.google\.com)\//.test(tab.url)) {
    field("choose").hidden = false;
    field("choose").onclick = () => chrome.tabs.create({url: chrome.runtime.getURL("batch.html#" + tab.id)});
  }
  const url = new URL(tab.url);
  const expected = url.origin + url.pathname.replace(/\/$/, "");
  const popupId = crypto.randomUUID();
  chrome.runtime.onMessage.addListener((message, sender, reply) => {
    if (sender.tab?.id !== tab.id || message.type !== "capsule-progress" || message.popupId !== popupId) return;
    field("title").textContent = count(message.count);
    reply(true);
  });
  async function load() {
    earlier.disabled = true;
    for (const id of ["save", "guide", "preview", "privacy"]) field(id).hidden = true;
    field("title").textContent = t("Reading this chat…", "正在读取对话…");
    field("status").textContent = t("Loading earlier messages automatically. Keep this popup open.", "正在自动加载更早的消息，请保持弹窗打开。");
    const [frame] = await chrome.scripting.executeScript({
      target: {tabId: tab.id}, func: captureChat, args: [expected, true, popupId],
    }).catch(() => []);
    const result = frame?.result;
    if (!result || result.error) {
      field("title").textContent = t("No chat saved", "尚未保存");
      field("status").textContent = errors[result?.error] || errors.page;
      earlier.hidden = result?.error !== "empty";
    } else {
      show(result);
    }
    earlier.disabled = false;
  }
  earlier.onclick = load;
  await load();
}

preview().catch(() => {
  field("title").textContent = t("No chat saved", "尚未保存");
  field("status").textContent = errors.page;
});
