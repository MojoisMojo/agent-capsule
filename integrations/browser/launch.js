// Only this redirect is web accessible. The collection page validates a
// private, single-use ticket before opening a site or asking for permissions.
if (window === top && /^#[a-f0-9]{32}(?:\.(?:zh|en))?$/.test(location.hash))
  location.replace(chrome.runtime.getURL("auto.html") + "#recall." + location.hash.slice(1));
