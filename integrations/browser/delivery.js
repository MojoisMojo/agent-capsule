import {waitUntil} from "./pacing.js";

// Native messaging has no cancellation API. Ignore late replies and abort
// both HTTP requests on cancellation, even if the transport never settles.
export function bounded(work, signal, ms) {
  const timer = new AbortController();
  const combined = AbortSignal.any([signal, timer.signal]);
  if (combined.aborted) return Promise.reject(combined.reason);
  let id, finished = false;
  const refresh = () => {
    if (finished || combined.aborted) return;
    clearTimeout(id);
    id = setTimeout(() => timer.abort(new DOMException("Timeout", "TimeoutError")), ms);
  };
  refresh();
  let cancel;
  const stopped = new Promise((_, reject) => {
    cancel = () => reject(combined.reason);
    combined.addEventListener("abort", cancel, {once:true});
  });
  return Promise.race([stopped, Promise.resolve().then(() => {
    combined.throwIfAborted();
    return work(combined,refresh);
  })]).finally(() => {
    finished = true;
    clearTimeout(id);
    combined.removeEventListener("abort", cancel);
  });
}

function receipt(result, size) {
  const count = n => Number.isSafeInteger(n) && n >= 0;
  if (count(result?.imported) && count(result.duplicates) && result.imported + result.duplicates === size &&
      count(result.keptBoth) && result.keptBoth <= result.imported) return "ok";
  if (result?.error === "invalid" && count(result.index) && result.index < size) return "invalid";
  if (result?.error === "busy") return "busy";
  return result?.error ? "rejected" : "receipt";
}

// One writer per run, independent of the tab visiting the next chat. Keep
// work in this page only. A lost response can be retried because the same
// snapshot imports as a duplicate, including after a keep-both import.
export function deliveryQueue({signal, send, confirmed, pending, report,
  attemptMs = 3000, finishMs = 5000, delays = [300, 900]}) {
  const end = new AbortController();
  const stop = AbortSignal.any([signal, end.signal]);
  const deferred = [];
  let tail = Promise.resolve(), bytes = 0, count = 0, endRequested = false, waiting = 0;
  const reason = () => signal.aborted ? "stopped" : "timeout";

  async function deliver(batch, lastPass = false) {
    const {items} = batch;
    // A validation failure identifies one item in a rolled-back batch.
    // Never split a transport error or guess which chat was rejected.
    let retries = 0;
    while (items.length) {
      if (stop.aborted) return pending(batch, reason());
      let result, status;
      try {
        const packet = {format:"capsule.browser.batch.v1",chats:items.map(item => item.chat)};
        result = await bounded(s => send(packet,s), stop, attemptMs);
        status = receipt(result,items.length);
      } catch (error) {
        status = stop.aborted ? reason() : error?.name === "TimeoutError" ? "timeout" : "connection";
      }
      report(batch,status);
      if (status === "ok") return confirmed(batch,result);
      if (status === "invalid") {
        pending({...batch,items:items.splice(result.index,1)},status);
        continue;
      }
      if (!lastPass && !stop.aborted && (waiting || status === "timeout")) return "defer";
      if (!lastPass && !stop.aborted && retries < delays.length && status !== "rejected") {
        await waitUntil(Date.now() + delays[retries++],stop);
        if (waiting) return "defer";
        continue;
      }
      // Let newer batches go first. If collection is still running, try
      // again at the end, when a competing writer may have released History.
      if (!lastPass && !stop.aborted && !endRequested) return "defer";
      return pending(batch,status);
    }
  }

  function release(batch) {
    count--;
    bytes -= batch.bytes;
  }
  function schedule(batch, lastPass) {
    waiting++;
    tail = tail.then(async () => {
      waiting--;
      if (await deliver(batch,lastPass) === "defer") deferred.push(batch);
      else release(batch);
    });
  }
  return {
    push(batch) {
      if (stop.aborted) return pending(batch,reason());
      const full = () => count >= 12 || bytes + batch.bytes > 64 * 1024 ** 2;
      while (full() && deferred.length) {
        const oldest = deferred.shift();
        release(oldest);
        pending(oldest,"backlog");
      }
      if (full()) return pending(batch,"backlog");
      bytes += batch.bytes;
      count++;
      schedule(batch,false);
    },
    get size() { return count; },
    async finish() {
      endRequested = true;
      const timer = setTimeout(() => end.abort(),finishMs);
      try {
        await tail;
        for (const batch of deferred) schedule(batch,true);
        await tail;
      } finally {
        deferred.length = 0;
        clearTimeout(timer);
      }
    },
  };
}
