import { useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { PollHealthContext } from '../model/poll-health-context';

export function usePollHealth(threshold = 3) {
  const report = useContext(PollHealthContext);
  const key = useId();
  const failures = useRef(0);
  const [stalled, setStalled] = useState(false);
  const failed = useCallback((nothingRead = false) => { if (++failures.current >= threshold || nothingRead) setStalled(true); }, [threshold]);
  const succeeded = useCallback(() => { failures.current = 0; setStalled(false); }, []);
  useEffect(() => { report?.(key, stalled); }, [report, key, stalled]);
  useEffect(() => () => report?.(key, false), [report, key]);
  return { stalled, failed, succeeded, showNotice: stalled && !report };
}
