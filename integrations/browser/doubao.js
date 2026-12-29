// Serialized by chrome.scripting into the isolated world of a selected Doubao
// tab. Only the saved chat in the address bar may be read. Never forward
// request metadata, raw identifiers, alternative replies or attachments.
export async function doubaoChat(expected, probe = false, popupId = null) {
  const origin = "https://www.doubao.com";
  const selected = () => location.origin === origin && origin + location.pathname.replace(/\/$/, "") === expected;
  const id = /^\/chat\/(?:bot\/chat\/)?(\d{1,32})\/?$/.exec(location.pathname)?.[1];
  if (!selected() || !id) return {error:"page"};
  if (probe) return document.readyState === "loading" ? {error:"changing"} : {ready:true};

  const encoder = new TextEncoder();
  const rows = new Map();
  const positions = new Set();
  const gap = {error:"gap"};
  const large = {error:"size"};
  const limit = 50;
  let bytes = 0, initial = 0;
  // Reject rounded JSON numbers. The web protocol normally sends IDs as
  // strings, and a rounded ID could silently select a different revision.
  const identifier = value => (typeof value === "string" || Number.isSafeInteger(value)) &&
    /^[\w-]{1,128}$/.test(value) ? String(value) : undefined;
  const index = value => (typeof value === "string" || typeof value === "number") && /^\d{1,16}$/.test(String(value)) && Number.isSafeInteger(Number(value)) ? Number(value) : undefined;
  const belongs = item => item?.conversation_id == null || identifier(item.conversation_id) === id;
  function timestamp(raw) {
    if (!/^(?:\d{10}(?:\.\d{1,6})?|\d{13})$/.test(String(raw))) return;
    const ms = Number(raw) < 1e10 ? Math.round(Number(raw) * 1000) : Number(raw);
    if (ms >= Date.UTC(2000,0) && ms < Date.UTC(2100,0)) return new Date(ms).toISOString();
  }
  function textOf(item) {
    if (Array.isArray(item.content_block) && item.content_block.length) {
      return item.content_block.filter(block => block && !hidden(block))
        .map(block => block?.content?.text_block?.text).filter(text => typeof text === "string").join("\n").trim();
    }
    if (item.content_type != null && Number(item.content_type) !== 2) return "";
    if (typeof item.content !== "string") return "";
    const raw = item.content.trim();
    if (!raw.startsWith("{") && !raw.startsWith("[")) return raw;
    try {
      const content = JSON.parse(raw);
      return typeof content?.text === "string" ? content.text.trim() : "";
    } catch { return ""; }
  }
  function hidden(item) {
    return item.is_hidden || item.is_deleted || item.is_recalled || item.is_revoked ||
      item.is_visible != null && ![true,1,"1","true"].includes(item.is_visible);
  }
  function add(row, alternatives, at) {
    if (!belongs(row)) return gap;
    if (hidden(row)) return;
    let item = row;
    if (row.regen_msg_list?.length) {
      // Never guess that the last generation is the one the user chose.
      if (!Array.isArray(row.regen_msg_list)) return gap;
      const shown = row.regen_msg_list.filter(entry => entry?.is_visible === true || entry?.is_visible === 1);
      if (shown.length !== 1 || !Array.isArray(shown[0].msg_id_list) || shown[0].msg_id_list.length !== 1) return gap;
      const key = identifier(shown[0].msg_id_list[0]);
      if (!key) return gap;
      if (alternatives && Object.hasOwn(alternatives,key)) item = alternatives[key];
      else if (key !== identifier(row.message_id)) return gap;
      if (!item || !belongs(item) || hidden(item) || item.message_id != null && identifier(item.message_id) !== key) return gap;
    }
    const author = item.sender_type ?? item.user_type ?? row.sender_type ?? row.user_type;
    const role = author === 1 || author === "1" ? "user" : author === 2 || author === "2" ? "assistant" : null;
    if (!role || item.role && item.role !== role && !(role === "assistant" && item.role === "bot")) return;
    const text = textOf(item);
    if (!text) return;
    const key = identifier(row.message_id ?? row.server_message_id);
    if (!key) return gap;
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

  async function page(anchor) {
    // The "singe" spelling is part of the site's message protocol.
    const query = {conversation_id:id, conversation_type:3, direction:1, anchor_index:anchor,
      limit, filter:{index_list:[]}, ext:{}, evaluate_ab_params:"", evaluate_common_params:""};
    const request = {channel:2, version:"1", cmd:3100, sequence_id:crypto.randomUUID(),
      uplink_body:{pull_singe_chain_uplink_body:query}};
    const response = await fetch(origin + "/im/chain/single?aid=497858&device_platform=web&version_code=20800", {
      mode:"same-origin", credentials:"same-origin", cache:"no-store", redirect:"error",
      method:"POST", headers:{"Content-Type":"application/json", "Agw-Js-Conv":"str"},
      body:JSON.stringify(request), signal:AbortSignal.timeout(12000),
    });
    if (response.status === 429) return {error:"rateLimited"};
    if (!response.ok || !response.body) return {error:"access"};
    const reader = response.body.getReader();
    const decoder = new TextDecoder("utf-8",{fatal:true});
    let body = "", length = 0;
    for (;;) {
      const {value,done} = await reader.read();
      if (done) break;
      length += value.length;
      if (length > 16 * 1024 ** 2) { await reader.cancel(); return large; }
      body += decoder.decode(value,{stream:true});
    }
    const data = JSON.parse(body + decoder.decode());
    const payload = data?.downlink_body ?? data?.data?.downlink_body;
    const chain = payload?.pull_singe_chain_downlink_body ?? payload?.pull_single_chain_downlink_body;
    if (!Array.isArray(chain?.messages) || !belongs(chain)) return {error:"layout"};
    return {chain};
  }

  let anchor = Number.MAX_SAFE_INTEGER, promisedMore = false;
  for (let n = 0; n < 250; n++) {
    if (n) await new Promise(resolve => setTimeout(resolve,600));
    if (!selected()) return {error:"page"};
    const blocked = globalThis.capsuleSiteLimit?.();
    if (blocked) return blocked;
    const result = await page(anchor).catch(() => ({error:"access"}));
    if (!selected()) return {error:"page"};
    if (result.error) return result;
    const {chain} = result;
    if (promisedMore && !chain.messages.length) return gap;
    promisedMore = chain.has_more === true || chain.has_more === 1;
    if (chain.has_more != null && !promisedMore && chain.has_more !== false && chain.has_more !== 0) return gap;
    let oldest = anchor;
    for (const row of chain.messages) {
      const at = index(row?.index_in_conv);
      if (at === undefined) return gap;
      const error = add(row,chain.regen_messages,at);
      if (error) return error;
      oldest = Math.min(oldest,at);
    }
    if (!n) initial = rows.size;
    if (popupId && !await chrome.runtime.sendMessage({type:"capsule-progress",popupId,count:rows.size}).catch(()=>false))
      return {error:"page"};
    if (chain.has_more === false || chain.has_more === 0 || chain.has_more == null && chain.messages.length < limit) {
      if (!rows.size) return {error:"empty"};
      const hash = await crypto.subtle.digest("SHA-256",encoder.encode("doubao-web:" + id));
      if (!selected()) return {error:"page"};
      const conversation = Array.from(new Uint8Array(hash), b => b.toString(16).padStart(2,"0")).join("");
      const messages = [...rows.values()].sort((a,b)=>a.at-b.at).map(row=>row.message);
      return {format:"capsule.browser.v1",client:"doubao-web",conversation,messages,coverage:{initial,reason:"settled"}};
    }
    const next = index(chain.next_anchor_index) ?? oldest;
    if (!chain.messages.length || next >= anchor || oldest >= anchor) return gap;
    anchor = next;
  }
  return {error:"limit"};
}
