// Only emit fixed labels and bounded counters. Never serialize a page
// result, error, browser profile, account, link, title or checkpoint.
export function doubaoCounts(data, stats = {}) {
  const add = (key,n = 1) => { stats[key] = (stats[key] || 0) + n; };
  const detail = data?.coverage ?? data;
  const type = detail?.trialType;
  if ([1,2,3].includes(type)) add((data.messages ? "readType" : "failedType") + type);
  const issues = ["type","identity","missingMessages","missingChain","login","denied","business",
    "fetch","timeout","stream","aborted","reader","encoding","temporary","http","json","empty","filtered","chain"];
  if (issues.includes(data?.issue)) add(data.issue);
  if (Number.isInteger(data?.code) && Math.abs(data.code) <= 99999999) add("status" + data.code);
  for (const key of ["hidden","unknownRole","noText","otherContent","noTextBlock","unreadableText",
    "retryFirstPage","retryLaterPage","retryFetch","retryTimeout","retryStream","retryTemporary","recovered"]) {
    const n = detail?.counts?.[key];
    if (Number.isSafeInteger(n) && n > 0 && n <= 1000000) add(key,n);
  }
  return stats;
}

export function sidebarLog(version, mode) {
  const sites = [];
  const start = performance.now();
  const elapsed = () => Math.round(performance.now()-start);
  const count = n => Number.isSafeInteger(n) && n >= 0 ? n : 0;
  const release = s => /^\d+(\.\d+){1,3}$/.test(s) ? s : "unknown";
  const browser = navigator.userAgent.includes("Edg/") ? "Edge" : navigator.brave ? "Brave" : "Chromium";
  const report = {format:"capsule.sidebar.v1", browser, version:release(version),
    registered:release(chrome.runtime.getManifest().version),mode,sites};
  let entry;
  function begin(site) {
    // A paused scan can resume after a different site has finished.
    entry = sites.find(row => row.site === site);
    if (!entry) {
      entry = {site, startMs:elapsed(), samples:[]};
      sites.push(entry);
    }
    entry.reason = "scanning";
    entry.found = 0;
    return entry;
  }
  function sample(data,found) {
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
    entry.endMs=elapsed();
    if (found!==undefined) entry.found=count(found);
    entry.reason=["settled","sidebar","stalled","limit","verification","login","rateLimited","stopped","timeout"].includes(reason)
      ? reason : "unavailable";
  }
  function delivery(site,status,unconfirmed = 0) {
    const row = sites.find(item => item.site === site);
    if (!row || !["ok","invalid","rejected","busy","timeout","connection","receipt","backlog","stopped"].includes(status)) return;
    const imports = row.imports ??= {unconfirmed:0};
    if (unconfirmed) imports.unconfirmed += count(unconfirmed);
    else imports[status] = (imports[status] || 0) + 1;
  }
  function download() {
    return URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:"application/json"}));
  }
  return {begin,sample,finish,delivery,download};
}
