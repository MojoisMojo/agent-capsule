import {yearStart,localDay} from "./calendar.js";
export {yearStart};

// A checkpoint describes visible content, not sidebar order or the date
// of the last click. Old chats can acquire new turns without a timestamp.
export function checkpointKey(client, mode, range) {
  // v1 could mark a clipped download as a complete conversation.
  return "capsule.checkpoint.v2." + client + "." + mode + (range === "year" ? ".year" : "");
}

export function checkpoint(key, storage) {
  try {
    const value = JSON.parse((storage || localStorage).getItem(key));
    if (Number.isSafeInteger(value?.at) && Array.isArray(value.hashes) && value.hashes.length &&
        value.hashes.length <= 2000 && value.hashes.every(hash => /^[0-9a-f]{64}$/.test(hash))) return value;
  } catch {}
}

export function commitCheckpoint(key, point, storage = localStorage) {
  if (checkpoint(key, storage)?.at >= point.at || !point.hashes.length) return false;
  storage.setItem(key, JSON.stringify(point));
  if (checkpoint(key+".partial", storage)?.at <= point.at) storage.removeItem(key+".partial");
  return true;
}

// Partial progress never enables the "since" menu or replaces a complete
// collection. Keep only verified revisions, newest first if storage is tight.
export function savePartial(key, point, storage = localStorage) {
  if (!Object.keys(point.revisions).length || checkpoint(key, storage)?.at >= point.at) return false;
  const prior = checkpoint(key+".partial", storage);
  if (prior?.at > point.at) return false;
  const revisions = {...point.revisions};
  let count = Object.keys(revisions).length;
  const known = new Set(prior?.hashes);
  for (const [stamp,hash] of Object.entries(prior?.revisions || {})) {
    if (count >= 2000) break;
    if (!revisions[stamp] && /^[0-9a-f]{64}$/.test(stamp) && known.has(hash)) {
      revisions[stamp] = hash;
      count++;
    }
  }
  storage.setItem(key+".partial",JSON.stringify({at:point.at,revisions,hashes:Object.values(revisions)}));
  return true;
}

async function digest(text) {
  const bytes = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return Array.from(new Uint8Array(bytes), b => b.toString(16).padStart(2, "0")).join("");
}

// A list clock is only a change detector for a previously confirmed read.
// Bind it to the exact service, account route and conversation. Never infer
// freshness from the ordering of links, a title, a creation day or an ID.
async function revision(item, now, chat) {
  const value = item?.revision;
  if (typeof value !== "string" || value.length > 40 || typeof item.url !== "string") return;
  const gemini = item.url.startsWith("https://gemini.google.com/");
  const client = gemini ? "gemini" : "chatgpt";
  const match = gemini ? /^https:\/\/gemini\.google\.com\/(?:u\/\d+\/)?(?:app|gem\/[a-f0-9]+)\/([a-f0-9]{1,64})$/.exec(item.url) :
    /^https:\/\/chatgpt\.com\/(?:g\/[\w-]+\/)?c\/([\w-]{1,128})$/.exec(item.url);
  if (!match) return;
  const time = gemini && /^\d{10}\.\d{9}$/.test(value) ?
    Number(value.slice(0,10))*1000 + Number(value.slice(11,14)) :
    !gemini && /^20\d\d-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3,9}(Z|\+00:00)$/.test(value) ? Date.parse(value) : NaN;
  if (!Number.isFinite(time) || time > now - 60000) return;
  if (chat) {
    if (chat.client !== client || chat.conversation !== await digest(client + ":" + match[1]) ||
        !["settled","no-scroll"].includes(chat.coverage?.reason)) return;
    let latest = 0;
    for (const message of chat.messages) {
      const at = Date.parse(message.postedAt);
      if (!Number.isFinite(at) || at > time || gemini && message.timeBasis !== "activity") return;
      latest = Math.max(latest,at);
    }
    // Gemini's list stamp can lag the exchange. Reject unrelated or
    // ambiguous clocks, even if the conversation ID happens to match.
    if (!latest || gemini && time-latest > 60000) return;
  }
  // Keep the old digest for unnamed chats. A rename invalidates a skip
  // even if the site leaves its last-message clock unchanged.
  return digest(JSON.stringify(item.title ? [item.url,value,item.title] : [item.url,value]));
}

export function scopeFilter(range, now, previous, complete, partial) {
  // A confirmed local full import covers a year subset, never vice versa.
  // Standalone downloads need a self-contained first file for each range.
  const full = range === "year" && complete?.at <= now ? complete : null;
  const fullHashes = new Set(full?.hashes);
  const confirmed = new Set(partial?.hashes);
  const known = new Set(previous?.hashes);
  if (range === "since" && !known.size && !confirmed.size) throw new Error("Missing collection point");
  if (!["all","since","year"].includes(range)) throw new Error("Unknown range");
  const cutoff = yearStart(now);
  const first = localDay(cutoff), last = localDay(now);
  const point = {at:now, hashes:[], revisions:{}};
  const eligible = saved => saved?.at <= now && (range !== "year" ||
    yearStart(saved.at) <= cutoff && localDay(yearStart(saved.at)) <= first);
  const forward = eligible(previous), resume = eligible(partial);
  async function skip(item) {
    if (range === "all" || !(forward && previous.revisions || full?.revisions || resume && partial.revisions)) return false;
    const key = await revision(item,now);
    if (!key) return false;
    let hash = resume && partial.revisions?.[key];
    if (!confirmed.has(hash)) {
      hash = forward && previous.revisions?.[key];
      if (!known.has(hash)) return fullHashes.has(full?.revisions?.[key]);
    }
    point.revisions[key] = hash;
    point.hashes.push(hash);
    return true;
  }
  const counts = {unchanged:0, undated:0, outside:0};
  async function select(original, item) {
    const chat = range === "year" ? clip(original) : original;
    const key = await revision(item,now,original);
    if (!chat) {
      // A fully dated, unchanged chat entirely before the moving window
      // cannot enter it later. Missing or future dates never qualify.
      if (key && original.messages.every(m => Date.parse(m.postedAt) < cutoff)) {
        point.revisions[key] = key;
        point.hashes.push(key);
      }
      return;
    }
    // Coverage is transient. Hash the stable session and its ordered turns,
    // including roles and original dates, without storing any source text.
    const fingerprint = (data,year = range === "year") => digest(JSON.stringify([data.client,data.conversation,data.messages,
      year ? data.positions || "year" : "full", ...(data.title ? [data.title] : [])]));
    const hash = await fingerprint(chat);
    point.hashes.push(hash);
    if (key) point.revisions[key] = hash;
    // Moving the start forward may only remove old turns. Check that
    // the earlier window already contained every currently eligible turn.
    const prior = range === "year" && forward && !known.has(hash) &&
      chat.messages.every(m => m.postedOn ? m.postedOn <= localDay(previous.at) : Date.parse(m.postedAt) <= previous.at)
      ? clip(original,previous.at) : null;
    if (range !== "all" && (known.has(hash) || resume && confirmed.has(hash) || prior && known.has(await fingerprint(prior)) ||
        fullHashes.size && fullHashes.has(await fingerprint(original,false)))) {
      counts.unchanged++;
      return;
    }
    return chat;
  }
  function clip(chat, at = now) {
    const start = at === now ? cutoff : yearStart(at);
    const from = at === now ? first : localDay(start), to = at === now ? last : localDay(at);
    const tally = at === now ? counts : {outside:0,undated:0};
    const positions = [];
    const messages = chat.messages.filter((message,i) => {
      const day = message.postedOn;
      if (day && /^20\d\d-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10) === day) {
        if (day < from || day > to) { tally.outside++; return false; }
        positions.push(i);
        return true;
      }
      const when = Date.parse(message.postedAt);
      if (!Number.isFinite(when)) { tally.undated++; return false; }
      if (when < start || when > at) { tally.outside++; return false; }
      positions.push(i);
      return true;
    });
    // The full-chat loader's initial count would be misleading here.
    if (messages.length) return {format:chat.format, client:chat.client, conversation:chat.conversation, messages,
      ...(chat.title ? {title:chat.title} : {}),
      ...(positions.some((position,i)=>position!==i) ? {positions} : {})};
  }
  return {select, skip, point, counts};
}
