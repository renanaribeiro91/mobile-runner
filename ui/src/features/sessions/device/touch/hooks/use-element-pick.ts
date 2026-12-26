import { useEffect, useRef, useState } from 'react';
import { invoke } from '../../../../../shared/runner/model/runner';
import type { Point } from '../types/device-input.types';
import { latestPerFrame } from '../model/latest-per-frame';

/** Points at an element of the app's page instead of touching the device. */
export function useElementPick({ sessionId, picking, onFail, onEnd }: { sessionId: string; picking: boolean; onFail: (error: unknown) => void; onEnd?: () => void }) {
  const failedPick = (error: unknown) => { onFail(error); onEnd?.(); };
  const hover = useRef((_: Point) => Promise.resolve<unknown>(undefined));
  hover.current = point => invoke('inspector.pick', { sessionId, action: 'hover', ...point }).catch(failedPick);
  const [hovering] = useState(() => latestPerFrame((point: Point) => hover.current(point)));
  // biome-ignore lint/correctness/useExhaustiveDependencies: only turning picking off matters.
  useEffect(() => {
    if (!picking) return;
    return () => { hovering.stop(); void invoke('inspector.pick', { sessionId, action: 'stop' }).catch(() => {}); };
  }, [picking]);
  return {
    hover: hovering.push,
    select(point: Point) { invoke('inspector.pick', { sessionId, action: 'select', ...point }).catch(failedPick); onEnd?.(); },
  };
}
