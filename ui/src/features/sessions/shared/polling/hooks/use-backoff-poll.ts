import { useEffect, useRef } from 'react';
import { nextPollDelay } from '../../../../../../../src/shared/domain/timing/poll-backoff.mjs';
import { POLL_BASE_MS } from '../../../../../../../src/shared/domain/timing/poll-backoff.constants.mjs';

/** Reads again every 2 s while the reads answer, waits longer (up to 30 s) while they fail, and stops while the page is hidden or `enabled` is false. `read` rejects when it did not answer. @returns the way to read now */
export function useBackoffPoll(read: () => Promise<unknown>, enabled: boolean) {
  const latest = useRef(read);
  latest.current = read;
  const now = useRef<() => void>(() => {});
  useEffect(() => {
    if (!enabled) return;
    let live = true;
    let running = false;
    let delay = POLL_BASE_MS;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const tick = async () => {
      clearTimeout(timer);
      if (!live || running || document.hidden) return;
      running = true;
      try { await latest.current(); delay = nextPollDelay(delay, true); } catch { delay = nextPollDelay(delay, false); }
      running = false;
      if (live && !document.hidden) timer = setTimeout(() => { void tick(); }, delay);
    };
    const resume = () => { if (!document.hidden) { delay = POLL_BASE_MS; void tick(); } };
    now.current = resume;
    document.addEventListener('visibilitychange', resume);
    void tick();
    return () => { live = false; clearTimeout(timer); document.removeEventListener('visibilitychange', resume); };
  }, [enabled]);
  return () => now.current();
}
