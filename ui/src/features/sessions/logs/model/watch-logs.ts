import { onRunner } from '../../../../shared/runner/runner';
/** A slow clock only covers a notice that never arrived (the core restarted); what keeps the view current is the core's notice. */
const COVER_MS = 30000;
/** A read that failed is tried again soon (it is a call to the core on this machine), waiting a little longer each time. */
const RETRY_FIRST_MS = 2000;
const RETRY_MAX_MS = 4000;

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
