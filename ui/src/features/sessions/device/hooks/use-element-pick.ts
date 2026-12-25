import { useEffect, useRef } from 'react';
import { invoke } from '../../../../shared/runner/runner';
import type { Point } from '../model/device-input.types';

/** Points at an element of the app's page instead of touching the device. */
export function useElementPick({ sessionId, picking, onFail, onEnd }: { sessionId: string; picking: boolean; onFail: (error: unknown) => void; onEnd?: () => void }) {
  // Picking: one request per frame at most, the latest point only; a point that arrives while one is in flight waits for it and replaces any older one (no queue).
  const hovered = useRef<Point | null>(null);
  const hoverFrame = useRef(0);
  const hoverBusy = useRef(false);
  const failedPick = (error: unknown) => { onFail(error); onEnd?.(); };
  function sendHover() {
    hoverFrame.current = 0;
    const point = hovered.current;
    if (!point || hoverBusy.current) return;
    hovered.current = null; hoverBusy.current = true;
    invoke('inspector.pick', { sessionId, action: 'hover', ...point }).catch(failedPick).finally(() => {
      hoverBusy.current = false;
      if (hovered.current && !hoverFrame.current) hoverFrame.current = requestAnimationFrame(sendHover);
    });
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: only turning picking off matters.
  useEffect(() => {
    if (!picking) return;
    return () => { cancelAnimationFrame(hoverFrame.current); hoverFrame.current = 0; hovered.current = null; void invoke('inspector.pick', { sessionId, action: 'stop' }).catch(() => {}); };
  }, [picking]);
  return {
    hover(point: Point) { hovered.current = point; if (!hoverFrame.current) hoverFrame.current = requestAnimationFrame(sendHover); },
    select(point: Point) { invoke('inspector.pick', { sessionId, action: 'select', ...point }).catch(failedPick); onEnd?.(); },
  };
}
