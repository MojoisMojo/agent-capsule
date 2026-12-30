// Serialized by chrome.scripting into the isolated world of a selected Doubao
// tab. Only the saved chat in the address bar may be read. Never forward
// request metadata, raw identifiers, alternative replies or attachments.
export async function doubaoChat(expected, probe = false, popupId = null, diagnostics = false) {
  const origin = "https://www.doubao.com";
  const selected = () => location.origin === origin && origin + location.pathname.replace(/\/$/, "") === expected;
  const id = /^\/chat\/(?:bot\/chat\/)?(\d{1,32})\/?$/.exec(location.pathname)?.[1];
  if (!selected() || !id) return {error:"page"};
  if (probe) return document.readyState === "loading" ||
    (document.readyState !== "complete" && !document.querySelector('[data-testid="union_message"]')) ? {error:"changing"} : {ready:true};

  const encoder = new TextEncoder();
  const rows = new Map();
  const positions = new Set(), skipped = new Set();
  const counts = {};
  const count = name => { counts[name] = (counts[name] || 0) + 1; };
  const gap = {error:"gap",issue:"chain"};
  const large = {error:"size"};
  let limit = 50, retried = false;
  let bytes = 0, initial = 0;
  // A rounded numeric ID could silently select a different revision.
  const identifier = value => (typeof value === "string" || Number.isSafeInteger(value)) &&
    /^[\w-]{1,128}$/.test(value) ? String(value) : undefined;
  const index = value => (typeof value === "string" || typeof value === "number") && /^\d{1,16}$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : undefined;
  const belongs = item => item?.conversation_id == null || identifier(item.conversation_id) === id;
  function timestamp(raw) {
    if (!/^(?:\d{10}(?:\.\d{1,6})?|\d{13})$/.test(String(raw))) return;
    const ms = Number(raw) < 1e10 ? Math.round(Number(raw) * 1000) : Number(raw);
    if (ms >= Date.UTC(2000,0) && ms < Date.UTC(2100,0)) return new Date(ms).toISOString();
  }
  const yes = value => [true,1,"1","true"].includes(value);
  const flagged = value => value != null && ![false,0,"0","false",""].includes(value);
  function hidden(item) {
    return !item || [item.is_hidden,item.is_deleted,item.deleted,item.is_recalled,item.is_revoked].some(flagged) ||
      [item.is_visible,item.control_info?.is_visible].some(value => value != null && !yes(value));
  }
  function decode(value) {
    if (typeof value !== "string") return value;
    const raw = value.trim();
    if (!raw.startsWith("{") && !raw.startsWith("[")) return raw;
    try { return JSON.parse(raw); } catch { return null; }
  }
  const clean = text => typeof text === "string" ? text.trim() : "";
  function textOf(item) {
    // chat_next stores the visible block as JSON in content_v2. Never use
    // a message summary as a fallback for a hidden or non-text block.
    const newer = decode(item.content_blocks_v2);
    if (item.content_blocks_v2 != null && !Array.isArray(newer)) return;
    const blocks = newer?.length ? newer : decode(item.content_block);
    if (item.content_block != null && !Array.isArray(blocks)) return;
    if (blocks?.length) {
      const parts = [];
      for (const block of blocks) {
        if (hidden(block)) continue;
        // Nested text may be a thought, a tool result or a citation.
        if ([block.parent_block_id,block.parent_id].some(id => id != null && ![0,"0",""].includes(id))) continue;
        const kind = block.block_type;
        if (kind != null && !["10000","2001"].includes(String(kind))) continue;
        const body = decode(block.content_v2 || block.content);
        if (kind != null && (!body || typeof body !== "object")) count("unreadableText");
        if (hidden(body) || body.thinking_block || body.text_block && hidden(body.text_block)) continue;
        const text = clean(body.text_block?.text) || (kind != null ? clean(body.text) : "");
        if (text) parts.push(text);
      }
      if (!parts.length) count("noTextBlock");
      return parts.join("\n");
    }
    // Legacy saved messages use both raw and JSON-encoded text. Do not
    // stringify the payload or read attachment names, TTS or tool fields.
    const kind = String(item.content_type ?? 2);
    if (!["1","2","200","2001"].includes(kind)) {
      count("otherContent");
      return;
    }
    const body = decode(item.content);
    if (hidden(body) || body.thinking_block) return;
    if (typeof body === "string") return body;
    if (clean(body.text)) return clean(body.text);
    const entities = body.entities ?? body.entity_list;
    if (Array.isArray(entities)) return entities.filter(entity => !hidden(entity) && !hidden(entity.entity_content))
      .map(entity => clean(entity.entity_content.text)).filter(Boolean).join("\n");
  }
  function roleOf(item,row) {
    // A zero sender_type is unspecified and must not mask user_type.
    const authors = [item.sender_type,item.user_type,row.sender_type,row.user_type]
      .filter(v => v != null && v !== 0 && v !== "0");
    const author = String(authors[0]);
    if (authors.some(v => ![1,2,"1","2"].includes(v) || String(v) !== author)) return;
    const role = author === "1" ? "user" : author === "2" ? "assistant" : null;
    if ([item.role,row.role].some(r => r && r !== role && !(role === "assistant" && r === "bot"))) return;
    return role;
  }
  function add(row, alternatives, at) {
    if (!belongs(row)) return gap;
    const key = identifier(row.message_id ?? row.server_message_id);
    function skip(reason) {
      if (positions.has(at) || rows.has(key)) return gap;
      if (key) skipped.add(key);
      skipped.add(at);
      count(reason);
    }
    if (hidden(row)) return skip("hidden");
    let item = row;
    if (row.regen_msg_list?.length) {
      // Never guess that the last generation is the one the user chose.
      if (!Array.isArray(row.regen_msg_list)) return gap;
      const shown = row.regen_msg_list.filter(entry => yes(entry?.is_visible) && !hidden(entry));
      if (shown.length !== 1 || !Array.isArray(shown[0].msg_id_list) || shown[0].msg_id_list.length !== 1) return gap;
      const key = identifier(shown[0].msg_id_list[0]);
      if (!key) return gap;
      if (alternatives && Object.hasOwn(alternatives,key)) item = alternatives[key];
      else if (key !== identifier(row.message_id)) return gap;
      if (!item || !belongs(item) || hidden(item) || item.message_id != null && identifier(item.message_id) !== key) return gap;
    }
    const role = roleOf(item,row);
    if (!role) return skip("unknownRole");
    const text = textOf(item);
    if (!text) return skip("noText");
    if (!key || skipped.has(key) || skipped.has(at)) return gap;
    const postedAt = timestamp(item.create_time);
    const prior = rows.get(key);
    if (prior) {
      if (prior.at !== at || prior.message.role !== role || prior.message.text !== text || prior.message.postedAt !== postedAt) return gap;
      return;
    }
    if (positions.has(at)) return gap;
    bytes += encoder.encode(text).length;
    if (bytes > 8 * 1024 ** 2 || rows.size >= 10000) return large;
    positions.add(at);
    rows.set(key,{at,message:{role,text,...(postedAt ? {postedAt} : {})}});
  }

  async function page(anchor,type,timeout) {
    // The "singe" spelling is part of the site's message protocol.
    const query = {conversation_id:id, conversation_type:type, direction:1, anchor_index:anchor,
      limit, filter:{index_list:[]}, ext:{}, evaluate_ab_params:"", evaluate_common_params:""};
    const request = {channel:2, version:"1", cmd:3100, sequence_id:crypto.randomUUID(),
      uplink_body:{pull_singe_chain_uplink_body:query}};
    const path = "/im/chain/single?aid=497858&device_platform=web&version_code=20800&doubao_device_platform=web" +
      "&real_aid=497858&pkg_type=release_version&samantha_web=1&web_platform=browser&use-olympus-account=1";
    const signal = AbortSignal.timeout(timeout);
    const options = {
      mode:"same-origin", credentials:"same-origin", cache:"no-store", redirect:"error",
      method:"POST", headers:{"Content-Type":"application/json; encoding=utf-8", "Agw-Js-Conv":"str"},
      body:JSON.stringify(request), signal,
    };
    // Browser errors may contain a private URL. Only report the operation
    // that failed, and never confuse invalid text with a dropped connection.
    function transport(error,stage) {
      if (signal.aborted || error?.name === "TimeoutError") return {error:"network",issue:"timeout"};
      if (error?.name === "AbortError") return {error:"access",issue:"aborted"};
      if (["TypeError","NetworkError"].includes(error?.name)) return {error:"network",issue:stage};
      return {error:"access",issue:"reader"};
    }
    let response;
    try { response = await fetch(origin + path, options); }
    catch (error) { return transport(error,"fetch"); }
    if (response.status === 429) return {error:"rateLimited"};
    if ([408,502,503,504].includes(response.status) && !response.headers.has("Retry-After"))
      return {error:"network",code:response.status,issue:"temporary"};
    if (!response.ok || !response.body) return {error:"access",code:response.status,
      issue:response.status === 401 ? "login" : response.status === 403 ? "denied" : "http"};
    let reader;
    try { reader = response.body.getReader(); }
    catch { return {error:"access",issue:"reader"}; }
    const decoder = new TextDecoder("utf-8",{fatal:true});
    let body = "", length = 0;
    for (;;) {
      let chunk;
      try { chunk = await reader.read(); }
      catch (error) { return transport(error,"stream"); }
      length += chunk.value?.byteLength || 0;
      if (length > 16 * 1024 ** 2) { reader.cancel().catch(() => {}); return large; }
      try { body += chunk.done ? decoder.decode() : decoder.decode(chunk.value,{stream:true}); }
      catch {
        reader.cancel().catch(() => {});
        return {error:"encoding",issue:"encoding"};
      }
      if (chunk.done) break;
    }
    // Preserve exact numeric IDs only if the browser exposes their source tokens.
    let data;
    try {
      data = JSON.parse(body,(key,value,context) =>
        typeof value === "number" && !Number.isSafeInteger(value) &&
        ["conversation_id","message_id","server_message_id"].includes(key) &&
        /^\d{16,32}$/.test(context?.source) ? context.source : value);
    } catch { return {error:"access",issue:"json"}; }
    const status = data?.status_code ?? data?.code ?? data?.err_no ?? data?.data?.status_code ??
      data?.BaseResp?.StatusCode ?? data?.error?.code;
    const code = status == null ? undefined : ["number","string"].includes(typeof status) &&
      /^-?\d{1,8}$/.test(String(status)) ? Number(status) : null;
    // Explicit statuses take precedence over localized notices. Keep the
    // text fallback for missing or unrecognized business codes.
    if (code === 401) return {error:"access",issue:"login",code};
    if (code === 403) return {error:"access",issue:"denied",code};
    if (code === 429) return {error:"rateLimited"};
    const desc = code === 0 ? "" : [data?.status_desc,data?.message,data?.msg,data?.err_msg,data?.data?.status_desc,
      data?.BaseResp?.StatusMessage,data?.error?.message].filter(x => typeof x === "string").join(" ").slice(0,512);
    if (/频繁|限流|too many|rate limit|频率/i.test(desc)) return {error:"rateLimited"};
    if (/安全|风控|限制|验证|权限|禁止|denied|forbidden|captcha|verify|blocked/i.test(desc))
      return {error:"access",issue:"denied",code};
    if (/登录|登陆|session expired|sign.in|log.in|unauthenticated/i.test(desc))
      return {error:"access",issue:"login",code};
    if (/鉴权|token|unauth|authentic/i.test(desc)) return {error:"access",issue:"denied",code};
    const payload = data?.downlink_body ?? data?.data?.downlink_body ?? data?.data ?? data;
    const found = payload?.pull_singe_chain_downlink_body ?? payload?.pull_single_chain_downlink_body;
    const chain = found?.single_chain ?? found;
    if (!belongs(found) || !belongs(chain)) return {error:"layout",issue:"identity"};
    const retry = /会话类型|conversation.?type|系统内部异常|系统内部错误|internal (?:server )?error/i.test(desc);
    if (code !== undefined && code !== 0) return {error:"layout",issue:retry ? "type" : "business",code,retry};
    if (!Array.isArray(chain?.messages)) return {error:"layout",
      issue:retry ? "type" : found ? "missingMessages" : "missingChain",retry};
    if (!chain.messages.length && (chain.has_more == null || [false,0].includes(chain.has_more)))
      return {error:"empty",issue:"empty",retry:true};
    return {chain};
  }

  // Match the type on page one only. Keep it pinned during pagination.
  let type = 3;
  const running = () => !popupId ||
    chrome.runtime.sendMessage({type:"capsule-progress",popupId,count:rows.size}).catch(()=>false);
  async function getPage(anchor,n) {
    const candidates = n ? [type] : [3,1,2];
    for (const candidate of candidates) {
      if (candidate !== type) await new Promise(resolve => setTimeout(resolve,1500));
      if (!selected()) return {error:"page"};
      const pause = globalThis.capsuleSiteLimit?.();
      if (pause) return pause;
      type = candidate;
      let result = await page(anchor,type,12000);
      // One transport retry per chat. A failed page has not contributed
      // any rows. Keep its anchor and type, and reduce the remaining pages.
      if (!retried && result.error === "network") {
        await new Promise(resolve => setTimeout(resolve,1500));
        if (!selected() || !await running() || !selected()) return {error:"page"};
        const blocked = globalThis.capsuleSiteLimit?.();
        if (blocked) return blocked;
        retried = true;
        count(n ? "retryLaterPage" : "retryFirstPage");
        count({fetch:"retryFetch",stream:"retryStream",timeout:"retryTimeout",temporary:"retryTemporary"}[result.issue]);
        limit = 20;
        result = await page(anchor,type,18000);
      }
      if (!result.retry || n || type === 2) return result;
    }
  }

  let anchor = Number.MAX_SAFE_INTEGER, previousOldest = Infinity, promisedMore = false;
  for (let n = 0; n < 250; n++) {
    if (n) await new Promise(resolve => setTimeout(resolve,600));
    if (!selected()) return {error:"page"};
    const result = await getPage(anchor,n);
    if (!selected()) return {error:"page"};
    if (result.issue === "login") result.document = performance.timeOrigin;
    if (promisedMore && result.issue === "empty") return gap;
    if (result.error) return {...result,trialType:type,...(diagnostics && retried ? {counts} : {})};
    const {chain} = result;
    if (promisedMore && !chain.messages.length) return gap;
    promisedMore = chain.has_more === true || chain.has_more === 1;
    if (chain.has_more != null && !promisedMore && chain.has_more !== false && chain.has_more !== 0) return gap;
    let oldest = Infinity;
    for (const row of chain.messages) {
      const at = index(row?.index_in_conv);
      if (at === undefined) return gap;
      const error = add(row,chain.regen_messages,at);
      if (error) return error;
      oldest = Math.min(oldest,at);
    }
    if (oldest >= previousOldest || oldest > anchor) return gap;
    previousOldest = oldest;
    if (!n) initial = rows.size;
    if (!await running()) return {error:"page"};
    if (chain.has_more === false || chain.has_more === 0 || chain.has_more == null && chain.messages.length < limit) {
      if (!rows.size) return {error:"filtered",issue:"filtered",trialType:type,counts};
      const hash = await crypto.subtle.digest("SHA-256",encoder.encode("doubao-web:" + id));
      if (!selected()) return {error:"page"};
      const conversation = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,"0")).join("");
      const messages = [...rows.values()].sort((a,b)=>a.at-b.at).map(row=>row.message);
      if (retried) count("recovered");
      return {format:"capsule.browser.v1",client:"doubao-web",conversation,messages,
        coverage:{initial,reason:"settled",...(diagnostics ? {trialType:type,counts} : {})}};
    }
    const next = index(chain.next_anchor_index) ?? index(chain.next_index) ?? oldest;
    if (next >= anchor) return gap;
    anchor = next;
  }
  return {error:"limit"};
}

// Installed only in a Doubao work tab. The page's scroll observer can
// stop after the initial render while the window is occluded. Keep IDs
// in this isolated world and corroborate the mounted sidebar before
// adding any entries from the site's non-project recent-chat list.
export function installDoubaoSidebar() {
  globalThis.capsuleDoubaoRecent = async (items, expected, job, diagnostic, limit) => {
    const origin = "https://www.doubao.com";
    const selected = () => location.origin === origin &&
      /^\/chat(?:\/(?:bot\/chat\/)?\d{1,32})?\/?$/.test(location.pathname) &&
      origin + location.pathname.replace(/\/$/, "") === expected && !new URL(location.href).searchParams.has("authuser");
    const anchors = new Set([...items].filter(([,item]) => !item.current).map(([id]) => id));
    const stalled = {reason:"stalled"};
    if (!job || anchors.size < 2) return stalled;
    const recent = new Map(), matches = new Set(), ignored = new Set();
    const cursors = new Set();
    const fields = ["project","workbench","device"];
    const empty = value => value == null || value === "" || value === "0" || value === 0;
    const grouped = chat => fields.some(kind => {
      const ref = chat[kind + "_reference"], key = kind + "_id";
      return !empty(chat[key]) || ref != null && (typeof ref !== "object" || Array.isArray(ref) ||
        Object.keys(ref).some(k => k !== key) || !empty(ref[key]));
    });
    const listed = chat => [1,"1"].includes(chat?.conversation_status) &&
      [chat.is_hidden,chat.is_deleted,chat.is_archived,chat.deleted,chat.archived,chat.hidden]
        .every(v => empty(v) || v === false || v === "false") &&
      (chat.is_visible == null || [true,1,"1","true"].includes(chat.is_visible));
    const path = "/im/chain/recent_conv?aid=497858&device_platform=web&version_code=20800&doubao_device_platform=web" +
      "&real_aid=497858&pkg_type=release_version&samantha_web=1&web_platform=browser&use-olympus-account=1";
    let cursor = 0;
    for (let pages = 1; pages <= 100; pages++) {
      if (pages > 1) await new Promise(resolve => setTimeout(resolve,800));
      if (!selected()) return {error:"page"};
      const pause = globalThis.capsuleSiteLimit?.();
      if (pause) return pause;
      if (!await chrome.runtime.sendMessage({type:"capsule-sidebar-page",job,pages}).catch(() => false))
        return {error:"page"};
      if (!selected()) return {error:"page"};
      const query = {direction:pages === 1 ? 3 : 1,conv_version:cursor,api_version:1,limit:20,
        message_count_per_conv:0,filter:{conversation_type:[],project_filter:1,device_filter:1},
        option:{not_need_message:true,need_complete_conversation:true,need_pc_pin_chain:true,
          pc_pin_query_type:1,exclude_archive:true,only_archive:false}};
      const request = {channel:2,version:"1",cmd:3200,sequence_id:crypto.randomUUID(),
        uplink_body:{pull_recent_conv_chain_uplink_body:query}};
      let data;
      try {
        const response = await fetch(origin + path,{method:"POST",mode:"same-origin",credentials:"same-origin",
          cache:"no-store",redirect:"error",signal:AbortSignal.timeout(12000),
          headers:{"Content-Type":"application/json; encoding=utf-8","Agw-Js-Conv":"str"},body:JSON.stringify(request)});
        if (response.status === 429) return {error:"rateLimited"};
        if (response.status === 401) return {error:"access",reason:"login",document:performance.timeOrigin};
        if (response.status === 403) return {error:"access"};
        if (!response.ok || !response.body) return stalled;
        const reader = response.body.getReader(), decoder = new TextDecoder("utf-8",{fatal:true});
        let body = "", size = 0;
        for (;;) {
          const {value,done} = await reader.read();
          if (done) break;
          size += value.length;
          if (size > 4 * 1024 ** 2) { await reader.cancel(); return stalled; }
          body += decoder.decode(value,{stream:true});
        }
        data = JSON.parse(body + decoder.decode(),(key,value,context) =>
          typeof value === "number" && !Number.isSafeInteger(value) &&
          ["conversation_id","next_conv_version"].includes(key) && /^\d{16,32}$/.test(context?.source) ?
            context.source : value);
      } catch { return stalled; }
      if (!selected()) return {error:"page"};
      const status = data?.status_code ?? data?.code ?? data?.err_no;
      const code = Number(status ?? 0);
      if (code === 401) return {error:"access",reason:"login",document:performance.timeOrigin};
      if (code === 403) return {error:"access"};
      if (code === 429) return {error:"rateLimited"};
      // A missing status still permits the legacy text fallback.
      if (status !== 0 && status !== "0") {
        const desc = [data?.status_desc,data?.message,data?.err_msg].filter(x => typeof x === "string").join(" ").slice(0,512);
        if (/频繁|限流|频率|too many|rate limit/i.test(desc)) return {error:"rateLimited"};
        if (/权限|验证|风控|captcha|denied|forbidden/i.test(desc)) return {error:"access"};
        if (/登录|登陆|log.in|sign.in/i.test(desc)) return {error:"access",reason:"login",document:performance.timeOrigin};
      }
      const page = data?.downlink_body?.pull_recent_conv_chain_downlink_body;
      if (code !== 0 || !Array.isArray(page?.cells) || page.cells.length > 100) return stalled;
      for (const cell of page.cells) {
        const chat = cell?.conversation;
        const id = chat?.conversation_id;
        if (typeof id !== "string" || !/^\d{1,32}$/.test(id)) return stalled;
        if (!listed(chat) && items.has(id)) return {...stalled,error:"page"};
        const ordinary = listed(chat) && [1,3,"1","3"].includes(chat.bot_type) && !grouped(chat);
        if (items.has(id)) {
          anchors.delete(id);
          if (ordinary && !items.get(id).current) matches.add(id);
          else matches.delete(id);
          continue;
        }
        if (!ordinary) {
          if (recent.has(id)) return stalled;
          ignored.add(id);
          continue;
        }
        if (ignored.has(id)) return stalled;
        if (recent.has(id)) continue;
        if (items.size + recent.size >= limit) return stalled;
        const title = !diagnostic && typeof chat.name === "string" && chat.name.length <= 4096 ?
          chat.name.replace(/[\p{Cc}\p{Cf}\p{Z}]+/gu," ").trim() : "";
        recent.set(id,{url:origin + "/chat/" + id,current:false,...(title ? {title} : {})});
      }
      if (pages === 1 && !matches.size) return {...stalled,error:"page"};
      if (page.has_more === false || page.has_more === 0) {
        if (anchors.size || matches.size < 2) return stalled;
        return {reason:"settled",pages,excluded:ignored.size,count:items.size + recent.size,
          ...(diagnostic ? {} : {items:[...items.values(),...recent.values()]})};
      }
      if (page.has_more !== true && page.has_more !== 1 || !page.cells.length) return stalled;
      cursor = page.next_conv_version;
      if (!(typeof cursor === "string" || Number.isSafeInteger(cursor)) ||
          !/^[1-9]\d{0,31}$/.test(String(cursor)) || cursors.has(String(cursor))) return stalled;
      cursors.add(String(cursor));
    }
    return stalled;
  };
}
