// @ts-check
/**
 * The requests the page script reports are the ones the inspector may also see. Where the inspector is attached it sees every request the WebView makes; what it
 * cannot see is what a native bridge sends in the WebView's place (a plugin that replaces fetch and XMLHttpRequest). So a request reported by the page counts
 * only when the inspector did not report the same one around then: `inspector(events)` tells what the inspector saw, `unseen(events)` waits a moment for it
 * and returns the page's reports it did not see.
 * @param {{ windowMs?: number, holdMs?: number, now?: () => number, sleep?: (ms: number) => Promise<unknown> }} [options]
 */
export function createRouteHttp({ windowMs = 6000, holdMs = 2500, now = Date.now, sleep = ms => new Promise(resolve => setTimeout(resolve, ms)) } = {}) {
  /** @type {Map<string, number>} */
  const seen = new Map();
  const keyOf = (/** @type {any} */ event) => `${event.method} ${event.url}`;
  return {
    /** @param {any[]} events */
    inspector(events) {
      const at = now();
      for (const event of events) if (event?.kind === 'http') seen.set(keyOf(event), at);
      for (const [key, when] of seen) if (at - when > windowMs * 4) seen.delete(key);
    },
    /** @param {any[]} events */
    async unseen(events) {
      const http = events.filter(event => event?.kind === 'http');
      if (!http.length) return [];
      const arrived = now();
      await sleep(holdMs);
      return http.filter(event => { const when = seen.get(keyOf(event)); return when === undefined || Math.abs(when - arrived) > windowMs; });
    },
  };
}
