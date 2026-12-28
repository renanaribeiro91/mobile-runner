import { useState } from 'react';
import { useRunner } from '../../../../../shared/runner/hooks/use-runner';
import type { Observe } from '../constants/session-observe.constants';
import { keepTab, lastTab } from '../model/last-tab';

/** The tab in front, and whether the Elements panel is picking on the mirrored screen. */
export function useObserveTab(sessionId: string, running: boolean) {
  const [observe, setObserve] = useState<Observe>(lastTab);
  const [picking, setPicking] = useState(false);
  // The inspector, the environment and the measures read a live app: with the session over only what was recorded remains.
  if (!running && observe !== 'logs' && observe !== 'usage') { setObserve('logs'); setPicking(false); }
  // The Elements panel's own arrow picks on the mirrored screen, as in Chrome: the pointer is over the mirror, not the page.
  useRunner('inspector.inspectMode', payload => {
    const { sessionId: id, on } = (payload ?? {}) as { sessionId?: string; on?: boolean };
    if (id === sessionId) setPicking(Boolean(on));
  });
  function choose(tab: Observe) {
    keepTab(tab); setObserve(tab);
    if (tab !== 'inspector') setPicking(false);
  }
  return { observe, choose, picking, endPick: () => setPicking(false) };
}
