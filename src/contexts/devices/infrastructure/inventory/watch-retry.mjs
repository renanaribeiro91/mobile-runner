// @ts-check
import { RETRY_MIN_MS, RETRY_MAX_MS } from './device-watch.constants.mjs';

/** Reopens a watcher that ended, waiting longer each time until `reset()`; after `stop()` it never reopens. @param {() => void} open @param {{ set: typeof setTimeout, clear: typeof clearTimeout }} timers */
export function createRetry(open, timers) {
  let stopped = false, delay = RETRY_MIN_MS;
  /** @type {ReturnType<typeof setTimeout> | undefined} */
  let timer;
  return {
    stopped: () => stopped,
    reset: () => { delay = RETRY_MIN_MS; },
    retry: () => { if (!stopped) { timer = timers.set(open, delay); delay = Math.min(delay * 2, RETRY_MAX_MS); } },
    stop: () => { stopped = true; timers.clear(timer); },
  };
}
