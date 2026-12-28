// Only emit fixed labels and bounded counters. Never serialize a page
// result, error, browser profile, account, link, title or checkpoint.
export function sidebarLog(version, mode) {
  const sites = [];
  const start = performance.now();
  const elapsed = () => Math.round(performance.now()-start);
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
  const release = s => /^\d+(\.\d+){1,3}$/.test(s) ? s : "unknown";
  const browser = navigator.userAgent.includes("Edg/") ? "Edge" : navigator.brave ? "Brave" : "Chromium";
  const report = {format:"capsule.sidebar.v1", browser, version:release(version),
    registered:release(chrome.runtime.getManifest().version),mode,sites};
  function begin(site) {
    const entry = {site, startMs:elapsed(), found:0, reason:"scanning", samples:[]};
    sites.push(entry);
    return entry;
  }
  function sample(data,found) {
    const entry = sites.at(-1);
    if (!entry || !data || entry.reason !== "scanning") return;
    const point = {ms:elapsed(),found:count(found)};
    for (const name of ["links","hidden","recognized","otherAccount","mounted","areas","quiet","width","viewport"])
      point[name]=count(data[name]);
    for (const name of ["background","busy","moved","recheck"]) point[name]=data[name]===true;
    point.scroll=(Array.isArray(data.scroll)?data.scroll:[]).slice(0,3)
      .map(row=>[count(row?.[0]),count(row?.[1]),count(row?.[2])]);
    entry.found=point.found;
    // Preserve the first observations and the last part of a long scan.
    if (entry.samples.length===300) entry.samples.splice(100,1);
    entry.samples.push(point);
  }
  function finish(reason,found) {
    const entry = sites.at(-1);
    entry.endMs=elapsed();
    if (found!==undefined) entry.found=count(found);
    entry.reason=["settled","sidebar","stalled","limit","verification","rateLimited","stopped","timeout"].includes(reason)
      ? reason : "unavailable";
  }
  function download() {
    return URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
  }
  return {begin,sample,finish,download};
}
