// Installed in the extension's isolated world. Long-running scroll loops
// can recheck the same document without sending any page text to Capsule.
export function installLimitCheck() {
  globalThis.capsuleSiteLimit = () => {
    if (!["https://chatgpt.com","https://gemini.google.com","https://www.doubao.com"].includes(location.origin)) return;
    const blocked = {error:"rateLimited"};
    const content = '[data-testid="union_message"],[data-testid="flow_chat_sidebar"],.flow-markdown-body,' +
      'nav,aside,[role="navigation"],[data-testid="history-sidebar"],' +
      'pre,code,form,[contenteditable="true"],[data-message-author-role="user"],[data-turn="user"],' +
      '[data-user-message-bubble],.user-message-bubble-color,.markdown,' +
      '[data-markdown-text-style="assistant-message"],user-query,model-response,message-content';
    const visible = el => !el.closest(content + ',[hidden],[inert],[aria-hidden="true"]') &&
      el.checkVisibility({opacityProperty:true,visibilityProperty:true});
    const notices = new Set();
    const actions = 'button,[role="button"],[aria-disabled="true"]';
    for (const el of document.querySelectorAll('[role="alert"],[role="dialog"],[data-testid="error-message"],'+actions)) {
      if (el.matches(actions)) {
        if (!/^(?:再试一次|重试|try again|retry)$/i.test(el.textContent.trim()) || !visible(el)) continue;
        // Retry can be nested inside a separate row of the error card.
        for (let parent=el.parentElement, n=0; parent && n<4 && parent!==document.body; n++,parent=parent.parentElement) {
          if (parent.querySelector(content) || parent.textContent.length > 500) break;
          notices.add(parent);
        }
      } else if (visible(el) && !el.querySelector(content) && el.textContent.length <= 500) notices.add(el);
    }
    for (const el of notices) {
      const text = el.innerText?.trim().replace(/\s+/g," ");
      if (!text) continue;
      const cn = /^(?:无法打开此聊天|无法加载(?:此|该)?(?:对话|聊天))。?\s*请在\s*((?:上午|下午)?\s*\d{1,2}:\d\d(?::\d\d)?)\s*重试/u.exec(text);
      const en = /^(?:unable to|could[n’']t|cannot|can[’']t|could not) (?:open|load) (?:this |the )?(?:chat|conversation)[.!]?\s*(?:please )?(?:try again|retry) (?:at|after) (\d{1,2}:\d\d(?::\d\d)?(?:\s*[ap]m)?)/i.exec(text);
      if (cn || en) return {...blocked, clock:(cn || en)[1].trim()};
      if (/^(?:too many requests|rate limit (?:reached|exceeded)|请求过于频繁|请求过多)(?:[.!。！\s]|$)/i.test(text) ||
          /^(?:无法打开此聊天。\s*请稍后重试|unable to (?:open|load) this chat\. please try again later)/i.test(text)) return blocked;
    }
    if (performance.getEntriesByType("navigation")[0]?.responseStatus === 429) return blocked;
  };
  return globalThis.capsuleSiteLimit();
}

// A new navigation has a fresh isolated world. Install before each probe,
// including redirects where the expected conversation URL never appears.
export async function guarded(tabId, func, args = []) {
  const target = {tabId};
  const [check] = await chrome.scripting.executeScript({target,func:installLimitCheck});
  if (check?.result) return check.result;
  const [frame] = await chrome.scripting.executeScript({target,func,args});
  return frame?.result;
}

// Interpret only local wall-clock times. Do not turn a just-expired
// retry message into an extra day's wait.
export function retryTime(clock, now = Date.now()) {
  const match = /^(上午|下午)?\s*(\d{1,2}):(\d\d)(?::(\d\d))?\s*(am|pm)?$/i.exec(clock);
  if (!match || match[1] && match[5]) return;
  let h = Number(match[2]);
  const m = Number(match[3]), s = Number(match[4] || 0), period = match[1] || match[5];
  if (m > 59 || s > 59 || h > 23 || period && (h < 1 || h > 12)) return;
  if (period) h = h % 12 + (/pm|下午/i.test(period) ? 12 : 0);
  const date = new Date(now);
  date.setHours(h,m,s,0);
  if (now - date.getTime() > 12*3600000) date.setDate(date.getDate()+1);
  if (date.getTime() > now) return date.getTime();
}

const key = client => "capsule.retryAfter." + client;
export function cooldown(client, now = Date.now(), storage) {
  try {
    const until = Number((storage || localStorage).getItem(key(client)));
    if (Number.isSafeInteger(until) && until > now) return {error:"rateLimited",until};
    if (until) (storage || localStorage).removeItem(key(client));
  } catch {}
}

export function rememberLimit(client, result, now = Date.now(), fallback = 60000, storage) {
  const requested = result.until || retryTime(result.clock, now);
  const until = Math.max(requested || now + fallback, cooldown(client, now, storage)?.until || 0);
  try { (storage || localStorage).setItem(key(client), String(until)); } catch {}
  return until;
}

export function limitNotice(client, result, t) {
  return pauseMessage(client, result)(t);
}

export function pauseMessage(client, result) {
  const time = new Date(rememberLimit(client, result)).toLocaleString();
  return t => t("Site requested a pause. Run again after ", "网站要求暂停。请在 ") +
    time + t(" (local time).", "（本机时间）后重新收集。");
}
