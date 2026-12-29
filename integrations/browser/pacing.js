import {cooldown, rememberLimit} from "./limits.js";

// Limit chat openings, not DOM probes or chats skipped by the revision filter.
// These are conservative client defaults, not quotas advertised by either site.
const spacing = 3000, batchSize = 10, rest = 15000;
const maxRetries = 2, maxWait = 60 * 60 * 1000;

export function sitePace(storage) {
  let interval = spacing, attempts = 0, healthy = 0, next = 0, retries = 0;
  return {
    readyAt: () => next,
    record(start, end, ok) {
      if (!ok || end - start >= 8000) {
        interval = Math.min(12000, interval * 2);
        healthy = 0;
      } else if (++healthy >= 3) {
        interval = Math.max(spacing, interval / 2);
        healthy = 0;
      }
      // A slow read can use up the whole interval. Keep the extra
      // backoff after it finishes, even when the next batch is due.
      const pause = ++attempts % batchSize === 0 ? rest : interval - spacing;
      next = Math.max(start + interval, end + pause);
    },
    retry(client, block, now = Date.now()) {
      const until = rememberLimit(client, block, now, 60000 * 2 ** retries, storage);
      if (retries >= maxRetries || until - now > maxWait) return;
      retries++;
      return until;
    },
  };
}

export function waitUntil(until, signal) {
  if (signal.aborted || until <= Date.now()) return Promise.resolve();
  return new Promise(resolve => {
    let timer;
    function done() {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    }
    function check() {
      const remaining = until - Date.now();
      if (remaining <= 0) done();
      else timer = setTimeout(check, remaining);
    }
    signal.addEventListener("abort", done, {once:true});
    check();
  });
}

export async function pacedRead(client, pace, signal, notify, read) {
  const next = pace.readyAt();
  if (next > Date.now()) {
    notify(next);
    await waitUntil(next, signal);
  }
  if (signal.aborted) return;
  // A different collection tab can extend the cooldown during our wait.
  const block = cooldown(client);
  if (block) return block;
  const start = Date.now();
  const data = await read().catch(() => null);
  pace.record(start, Date.now(), !!data?.messages);
  return data;
}
