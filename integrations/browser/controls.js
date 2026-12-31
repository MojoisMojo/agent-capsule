import {checkpoint, checkpointKey} from "./scope.js";

export const field = id => document.getElementById(id);
const runLanguage = /^#recall\.[a-f0-9]{32}\.(zh|en)$/.exec(location.hash)?.[1];
let zh = (runLanguage || chrome.i18n.getUILanguage()).startsWith("zh");
export const t = (en, cn) => zh ? cn : en;
// Store both renderings of the current message. Switching languages never
// reruns a collection action or retains a callback over a live job.
export function text(el, en, cn = en) {
  if (typeof en === "function") {
    const format = en;
    en = format((english, chinese) => english);
    cn = format((english, chinese) => chinese);
  }
  el.dataset.en = en;
  el.dataset.zh = cn;
  el.textContent = t(en, cn);
}

function translate() {
  document.documentElement.lang = t("en", "zh-CN");
  for (const el of document.querySelectorAll("[data-zh]")) {
    el.dataset.en ??= el.textContent;
    el.textContent = t(el.dataset.en, el.dataset.zh);
  }
  const button = field("language");
  if (button) button.lang = t("zh-CN", "en");
}

const doubaoName = t => t("Doubao","豆包");
export const siteName = (service, t) => service.id === "doubao-web" ? doubaoName(t) : service.name;
export const services = [
  {id:"chatgpt", name:"ChatGPT", site:"https://chatgpt.com", home:"https://chatgpt.com/"},
  {id:"gemini", name:"Gemini", site:"https://gemini.google.com", home:"https://gemini.google.com/app"},
  {id:"doubao-web", get name() { return doubaoName(t); }, site:"https://www.doubao.com", home:"https://www.doubao.com/chat/"},
];
export const chosen = () => services.filter(s => field(s.id).checked);
export const accessFor = direct => ({
  origins:chosen().map(s => s.site + "/*"), permissions:direct ? ["nativeMessaging"] : [],
});

export function updateRange(reset = true) {
  const selected = chosen();
  const mode = field("destination").value;
  const points = selected.map(s => checkpoint(checkpointKey(s.id, mode)));
  const ready = points.length > 0 && points.every(Boolean);
  const range = field("range");
  field("since").disabled = !ready;
  if (reset || (!ready && range.value === "since")) range.value = ready ? "since" : "all";
  const date = ready && points.length === 1 ? new Date(points[0].at).toLocaleDateString() : "";
  text(field("scopeNote"), t => range.value === "since" ?
    t("New and changed chats, including earlier turns.", "只保存新增或有变化的会话，包含这些会话的前文。") + (date ? " · " + date : "") :
    range.value === "year" ?
    t("Save dated messages from the past 12 months. Skip unchanged chats and undated messages.", "只保存近 12 个月有明确日期的消息，跳过重复会话和无日期消息。") :
    t("All visible sidebar chats, including undated messages.", "收集侧栏可见会话，包含没有日期的消息。"));
  field("confirm").disabled = !selected.length;
  text(field("confirm"), t => mode === "import" ? t("Confirm collection", "确认收集") : t("Confirm download", "确认打包"));
  text(field("privacyNote"), t => mode === "import" ?
    t("Reads messages and visible titles in a separate window. Sites may record visits.", "在独立窗口读取正文和可见标题，网站可能记录访问。") :
    t("Downloads messages and visible titles in unencrypted .capchat files.", "正文和可见标题将存入未加密的 .capchat 文件。"));
}

export function controls(tab) {
  const current = services.find(s => tab?.url?.startsWith(s.site + "/"));
  // Fixed extension markup only. Never interpolate data read from a site.
  field("sources").innerHTML = `
    <div class="sites">
      <label><input type="checkbox" id="chatgpt"> <span data-zh="ChatGPT（网页端）">ChatGPT (Web)</span> <small id="chatgptState"></small></label>
      <label><input type="checkbox" id="gemini"> <span data-zh="Gemini（网页端）">Gemini (Web)</span> <small id="geminiState"></small></label>
      <label><input type="checkbox" id="doubao-web"> <span data-zh="豆包（网页端）">Doubao (Web)</span> <small id="doubao-webState"></small></label>
    </div>
    <label class="choice"><span data-zh="收集范围">Range</span>
      <select id="range">
        <option value="year" data-zh="近一年">Past year</option>
        <option value="since" id="since" data-zh="上次收集后">Since last collection</option>
        <option value="all" data-zh="全部会话">All chats</option>
      </select>
    </label>
    <p class="hint" id="scopeNote"></p>
    <label class="choice"><span data-zh="保存到">Save to</span>
      <select id="destination">
        <option value="import" data-zh="本机 Cap">Local Cap</option>
        <option value="download" data-zh="文件，带到其他电脑">File for another computer</option>
      </select>
    </label>
    <label class="remember"><input id="remember" type="checkbox"><span data-zh="记住网站授权和保存方式">Remember access and destination</span></label>
    <button id="confirm" type="button"></button>
    <p class="hint" id="privacyNote"></p>`;
  translate();
  const language = field("language");
  if (language) language.onclick = () => {
    zh = !zh;
    translate();
  };
  // The active tab identifies single-chat tools. Bulk collection starts with every site.
  for (const service of services) field(service.id).checked = true;
  function selection() {
    const modes = chosen().map(s => localStorage.getItem("capsule.quick." + s.site));
    field("remember").checked = !!modes.length && modes.every(Boolean);
    field("destination").value = modes.length && modes.every(m => m === "download") ? "download" : "import";
    updateRange();
  }
  field("sources").onchange = event => {
    if (event.target === field("range")) updateRange(false);
    else if (event.target === field("destination")) updateRange();
    else if (event.target !== field("remember")) selection();
  };
  selection();
  return current;
}
