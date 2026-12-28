// A checkpoint describes visible content, not sidebar order or the date
// of the last click. Old chats can acquire new turns without a timestamp.
export function checkpointKey(client, mode, range) {
  // v1 could mark a clipped download as a complete conversation.
  return "capsule.checkpoint.v2." + client + "." + mode + (range === "year" ? ".year" : "");
}

export function checkpoint(key) {
  try {
    const value = JSON.parse(localStorage.getItem(key));
    if (Number.isSafeInteger(value?.at) && Array.isArray(value.hashes) && value.hashes.length &&
        value.hashes.length <= 2000 && value.hashes.every(hash => /^[0-9a-f]{64}$/.test(hash))) return value;
  } catch {}
}

export function commitCheckpoint(key, point) {
  if (checkpoint(key)?.at >= point.at || !point.hashes.length) return false;
  localStorage.setItem(key, JSON.stringify(point));
  return true;
}

// Subtract one calendar year in local time, clamping Feb 29 to Feb 28.
export function yearStart(now) {
  const date = new Date(now);
  const month = date.getMonth();
  date.setFullYear(date.getFullYear() - 1);
  if (date.getMonth() !== month) date.setDate(0);
  return date.getTime();
}

export function scopeFilter(range, now, previous) {
  const known = new Set(previous?.hashes);
  if (range === "since" && !known.size) throw new Error("Missing collection point");
  if (!["all","since","year"].includes(range)) throw new Error("Unknown range");
  const cutoff = yearStart(now);
  const localDay = ms => {
    const date = new Date(ms);
    return [date.getFullYear(),String(date.getMonth()+1).padStart(2,"0"),String(date.getDate()).padStart(2,"0")].join("-");
  };
  const first = localDay(cutoff), last = localDay(now);
  const point = {at:now, hashes:[]};
  const counts = {unchanged:0, undated:0, outside:0};
  async function select(original) {
    const chat = range === "year" ? clip(original) : original;
    if (!chat) return;
    // Coverage is transient. Hash the stable session and its ordered turns,
    // including roles and original dates, without storing any source text.
    const bytes = new TextEncoder().encode(JSON.stringify([chat.client, chat.conversation, chat.messages,
      range === "year" ? chat.positions || "year" : "full"]));
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    const hash = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, "0")).join("");
    point.hashes.push(hash);
    if (range !== "all" && known.has(hash)) {
      counts.unchanged++;
      return;
    }
    return chat;
  }
  function clip(chat) {
    const positions = [];
    const messages = chat.messages.filter((message,i) => {
      const day = message.postedOn;
      if (day && /^20\d\d-\d\d-\d\d$/.test(day) && Number.isFinite(Date.parse(day)) && new Date(day).toISOString().slice(0,10) === day) {
        if (day < first || day > last) { counts.outside++; return false; }
        positions.push(i);
        return true;
      }
      const when = Date.parse(message.postedAt);
      if (!Number.isFinite(when)) { counts.undated++; return false; }
      if (when < cutoff || when > now) { counts.outside++; return false; }
      positions.push(i);
      return true;
    });
    // The full-chat loader's initial count would be misleading here.
    if (messages.length) return {format:chat.format, client:chat.client, conversation:chat.conversation, messages,
      ...(positions.some((position,i)=>position!==i) ? {positions} : {})};
  }
  return {select, point, counts};
}
