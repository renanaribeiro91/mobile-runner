import { onRunner } from '../../../../../shared/runner/model/runner';
import { COVER_MS, RETRY_FIRST_MS, RETRY_MAX_MS } from '../constants/watch-logs.constants.ts';

/**
 * Reads once now, then calls `read` when the core says this session wrote a log, when the window becomes visible again, after a failed read (with a growing wait) and, rarely, on a slow clock.
 * Nothing is read while the window is hidden. `read` resolves `false` when it did not get an answer.
 * @returns the way to stop watching
 */
export function watchLogs(sessionId: string, read: () => Promise<boolean>): () => void {
  let retry: ReturnType<typeof setTimeout> | undefined;
  let wait = RETRY_FIRST_MS;
  let live = true;
  const run = () => {
    clearTimeout(retry);
    if (document.hidden) return;
    void read().then(answered => {
      if (answered) { wait = RETRY_FIRST_MS; return; }
      if (live && !document.hidden) retry = setTimeout(run, wait);
      wait = Math.min(wait * 2, RETRY_MAX_MS);
    });
  };
  run();
  const unsubscribe = onRunner('logs.appended', payload => { if (payload?.sessionId === sessionId) run(); });
  const timer = setInterval(run, COVER_MS);
  document.addEventListener('visibilitychange', run);
  return () => { live = false; clearTimeout(retry); unsubscribe(); clearInterval(timer); document.removeEventListener('visibilitychange', run); };
}
