import { useCallback, useRef, useState } from 'react';

/** One action at a time: while it runs the button is disabled (no double click) and shows a spinner with a verb. */
export function useBusy() {
  const [busy, setBusy] = useState(false);
  const running = useRef(false);
  const run = useCallback(async (task: () => Promise<unknown>) => {
    if (running.current) return;
    running.current = true; setBusy(true);
    try { await task(); } finally { running.current = false; setBusy(false); }
  }, []);
  return { busy, run };
}
