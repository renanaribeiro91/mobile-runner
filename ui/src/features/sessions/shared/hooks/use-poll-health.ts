import { createContext, useCallback, useContext, useEffect, useId, useRef, useState } from 'react';

export const pollStalledText = 'Sem resposta do Runner há alguns segundos; tentando de novo.';

const Slot = createContext<((key: string, stalled: boolean) => void) | null>(null);
/** One notice per screen: polls inside the provider report to it instead of showing their own. */
export const PollHealthSlot = Slot.Provider;

export function usePollHealth(threshold = 3) {
  const report = useContext(Slot);
  const key = useId();
  const failures = useRef(0);
  const [stalled, setStalled] = useState(false);
  const failed = useCallback((nothingRead = false) => { if (++failures.current >= threshold || nothingRead) setStalled(true); }, [threshold]);
  const succeeded = useCallback(() => { failures.current = 0; setStalled(false); }, []);
  useEffect(() => { report?.(key, stalled); }, [report, key, stalled]);
  useEffect(() => () => report?.(key, false), [report, key]);
  return { stalled, failed, succeeded, showNotice: stalled && !report };
}
