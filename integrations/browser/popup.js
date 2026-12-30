import {listChats, readChat} from "./capture.js";
import {cooldown,guarded,limitNotice} from "./limits.js";
import {controls, field, t, chosen, accessFor} from "./controls.js";

const [tab] = await chrome.tabs.query({active:true, currentWindow:true});
const current = controls(tab);
const granted = await chrome.permissions.getAll();
field("sources").disabled = false;
function notice(text) {
  field("notice").hidden = false;
  field("notice").textContent = text;
}
if (current) {
  field("tools").hidden = field("checkPanel").hidden = false;
  field("choose").onclick = () => chrome.tabs.create({url:chrome.runtime.getURL("batch.html#" + tab.id)});
  field("single").onclick = () => {
    field("manual").hidden = false;
    field("single").disabled = true;
    preview().catch(() => notice(errors.page));
  };
  field("check").onclick = () => launch("check");
}

field("confirm").onclick = () => launch(field("destination").value);
async function launch(mode) {
  const checking = mode === "check";
  const access = checking ? {origins:[current.site + "/*"]} : accessFor(mode === "import");
  const source = current ? tab.id : 0;
  const borrowed = access.origins.filter(origin => !granted.origins.includes(origin));
  const nonce = crypto.randomUUID();
  field("sources").disabled = true;
  field("check").disabled = true;
  let allowed = false;
  try {
    allowed = await chrome.permissions.request(access);
    if (!allowed) {
      notice(t("Access declined. Nothing collected.", "未授权，没有收集任何内容。"));
      return;
    }
    const settings = checking ? {client:current.id} :
      {sites:chosen().map(s => s.id), range:field("range").value, remember:field("remember").checked};
    localStorage.setItem("capsule.launch", JSON.stringify({nonce, source, at:Date.now(), mode, borrowed, ...settings}));
    await chrome.tabs.create({url:chrome.runtime.getURL("auto.html#" + source + "." + nonce)});
  } catch {
    if (allowed && borrowed.length) await chrome.permissions.remove({origins:borrowed}).catch(() => {});
    notice(t("Unable to start. Check Chrome permissions.", "启动失败，请检查 Chrome 权限。"));
  } finally {
    field("sources").disabled = field("check").disabled = false;
  }
}

const errors = {
  page: t("Open a saved conversation on ChatGPT, Gemini or Doubao and try again.", "请在 ChatGPT、Gemini 或豆包已保存的会话中重新打开扩展。"),
  access: t("Check your sign-in and reload this page.", "请确认已登录并刷新当前网页。"),
  network: t("Doubao connection failed after a retry. Check your network and try again.", "重试后仍未能读取豆包会话，请检查网络后重试。"),
  encoding: t("Unable to decode the Doubao response.", "豆包返回的内容无法解码。"),
  layout: t("Could not read the chat format.", "未能识别会话格式。"),
  filtered: t("No supported visible text. Use Check this chat to see the counts.", "消息里没有可识别的可见正文。点「检查本页」可查看计数。"),
  gap: t("Could not confirm the complete message order. Retry after reloading.", "无法确认完整的消息顺序，请刷新后重试。"),
  limit: t("Paging stopped before the first message.", "翻页达到上限，未读到会话开头。"),
  empty: t("Wait for the chat to finish loading and try again.", "尚未读到消息，请等页面加载完后再试。"),
  size: t("This chat exceeds the preview limit. Use an account export.", "对话已超出预览上限，请使用账号导出。"),
};
const count = n => t(n + " messages", n + " 条消息");
const earlier = field("earlier");
earlier.textContent = t("Retry loading earlier messages", "重新加载前文");
field("save").textContent = t("Save chat", "保存对话");
field("privacy").textContent = t("Unencrypted text and title when available. Some dates may be missing.", "正文和可见标题以明文保存，部分消息可能缺少日期。");

function show(data) {
  const client = current.name;
  field("title").textContent = [client, data.title, count(data.messages.length)].filter(Boolean).join(" · ");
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
  for (const {role, text, postedAt, postedOn} of data.messages) {
    const entry = document.createElement("article");
    const author = document.createElement("strong");
    author.textContent = role === "user" ? t("You", "你") : client;
    author.textContent += " · " + (postedAt ? new Date(postedAt).toLocaleString() : postedOn || t("No date", "无日期"));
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
    const result = cooldown(current.id) || await readChat(tab.id, expected, true, popupId).catch(() => null);
    if (!result || result.error) {
      field("title").textContent = t("No chat saved", "尚未保存");
      field("status").textContent = result?.error === "rateLimited" ? limitNotice(current.id,result,t) : errors[result?.error] || errors.page;
      earlier.hidden = result?.error !== "empty";
    } else {
      const sidebar = await guarded(tab.id, listChats, [null, expected, false, null, "current"]).catch(() => null);
      const title = sidebar?.items?.find(item => item.current)?.title;
      if (title) result.title = title;
      show(result);
    }
    earlier.disabled = false;
  }
  earlier.onclick = load;
  await load();
}
