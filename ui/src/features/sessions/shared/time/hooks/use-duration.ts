import { useEffect, useState } from 'react';
import { formatDuration } from '../model/elapsed';
import type { RowView } from '../../../workspace/facts/types/session-facts.types';

/** How long the item ran: ticking while it runs, fixed at its last change once it ended. */
export function useDuration(row: Pick<RowView, 'createdAt' | 'updatedAt' | 'ended'>, live: boolean) {
  const running = live && !row.ended;
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!running) return;
    setNow(Date.now());
    const tick = () => { if (!document.hidden) setNow(Date.now()); };
    const timer = setInterval(tick, 1000);
    document.addEventListener('visibilitychange', tick);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', tick); };
  }, [running]);
  if (!row.createdAt) return '';
  const end = running ? now : row.ended && row.updatedAt ? new Date(row.updatedAt).getTime() : NaN;
  return Number.isNaN(end) ? '' : formatDuration(end - new Date(row.createdAt).getTime());
}
