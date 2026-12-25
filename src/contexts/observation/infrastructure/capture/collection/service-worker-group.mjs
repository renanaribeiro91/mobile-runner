/**
 * Service worker console lines repeat (cache hits, "sync", update checks): identical ones within a short window become one line
 * with a count; each repeat keeps its own time in `detail.times`, so expanding the line loses nothing.
 * Other lines, and anything else the worker says, pass straight through. `flush()` writes what is still held.
 */
export function createServiceWorkerGroup(append, { windowMs = 1000, setTimer = setTimeout } = {}) {
  const held = new Map();
  let timer;
  const write = async () => {
    timer = undefined;
    const groups = [...held.values()]; held.clear();
    for (const group of groups) await append({ ...group.log, ...(group.times.length > 1 ? { count: group.times.length, ts: group.times[0], detail: { ...group.log.detail, times: group.times } } : {}) }).catch(() => {});
  };
  return {
    /** True when the group took the line (it is written later). */
    take(log) {
      if (log.channel !== 'console' || log.detail?.serviceWorker !== true) return false;
      const key = `${log.severity}\n${log.message}`, ts = log.ts ?? new Date().toISOString();
      const group = held.get(key);
      if (group) group.times.push(ts); else held.set(key, { log, times: [ts] });
      timer ??= setTimer(write, windowMs);
      timer.unref?.();
      return true;
    },
    async flush() { clearTimeout(timer); await write(); },
  };
}
