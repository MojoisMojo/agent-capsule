// The launch URL carries no credentials. Load the matching ticket from
// this installation, never an address or site list supplied by a web page.
export async function claimReceiver(job) {
  if (!/^[a-f0-9]{32}$/.test(job)) throw new Error();
  const ticket = chrome.runtime.getURL("requests/" + job + ".json");
  const {port, secret} = await (await fetch(ticket, {cache:"no-store",signal:AbortSignal.timeout(3000)})).json();
  if (!Number.isInteger(port) || port < 1024 || port > 65535 || !/^[\w-]{43}$/.test(secret)) throw new Error();
  const base = "http://127.0.0.1:" + port;
  const options = {credentials:"omit", redirect:"error", cache:"no-store"};
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret));
  const proof = Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("");
  async function post(path, data, signal) {
    const pair = await fetch(base + "/pair", {...options, signal:signal || AbortSignal.timeout(5000)});
    if (!pair.ok || (await pair.json()).proof !== proof) throw new Error();
    const zip = data instanceof File;
    const result = await fetch(base + path, {...options, method:"POST",
      headers:{"x-capsule-web":secret,...(zip?{"content-type":"application/zip"}:{})},
      body:zip ? data : data && JSON.stringify(data), signal:signal || AbortSignal.timeout(120000)});
    if (!result.ok && path === "/import") {
      if (result.status === 409) return {error:"busy"};
      const failure = await result.json().catch(() => null);
      if (result.status === 400 && failure?.error === "invalid") return {error:"invalid",index:failure.index};
      return {error:"rejected"};
    }
    if (!result.ok) throw new Error();
    return result.json();
  }
  const {sites,diagnose,selected,range,collectedAt,empty} = await post("/claim",undefined,AbortSignal.timeout(8000));
  let waiting = false;
  const heartbeat = () => post(waiting ? "/alive/login" : "/alive",undefined,AbortSignal.timeout(5000)).catch(() => {});
  const timer = setInterval(heartbeat,60000);
  function waitingForLogin(value) {
    waiting = value;
    if (waiting) heartbeat();
  }
  function close() {
    clearInterval(timer);
    window.removeEventListener("pagehide", close);
    return fetch(base + "/done", {...options, method:"POST", headers:{"x-capsule-web":secret},
      signal:AbortSignal.timeout(1500), keepalive:true}).catch(() => {});
  }
  window.addEventListener("pagehide", close);
  if (diagnose) return {sites:diagnose, diagnose:true, close};
  return {sites:selected || sites, range, collectedAt, empty, waitingForLogin, send:(data,signal) => post("/import", data,signal), zip:(site,file) => post("/zip/"+site,file),
    pack:() => post("/export"), close};
}
