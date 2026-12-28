import { useEffect, useRef, useState } from 'react';
import { ask, invoke } from '../../../../../shared/runner/model/runner';
import type { Point } from '../../touch/types/device-input.types';
import type { Found } from '../types/element-outline.types';
import type { Options } from '../types/use-element-pick.types';
import { latestPerFrame } from '../../touch/model/latest-per-frame';
import { useElementOutline } from './use-element-outline';

/** Points at an element of the app's page instead of touching the device. */
export function useElementPick({ sessionId, picking, size, onFail, onEnd }: Options) {
  const outline = useElementOutline();
  /** The pointer is over the picture: an answer that comes after it left draws nothing. */
  const over = useRef(false);
  const failedPick = (error: unknown) => { onFail(error); onEnd?.(); };
  const at = (point: Point) => ({ sessionId, ...point, ...(size.current ? { width: size.current.width, height: size.current.height } : {}) });
  const hover = useRef((_: Point) => Promise.resolve<unknown>(undefined));
  hover.current = point => ask<Found>('inspector.pick', { action: 'hover', ...at(point) }).then(found => { if (over.current) outline.show(found, size.current); }, failedPick);
  const [hovering] = useState(() => latestPerFrame((point: Point) => hover.current(point)));
  function leave() { over.current = false; hovering.stop(); outline.hide(); }
  // biome-ignore lint/correctness/useExhaustiveDependencies: only turning picking off matters.
  useEffect(() => {
    if (!picking) return;
    return () => { leave(); void invoke('inspector.pick', { sessionId, action: 'stop' }).catch(() => {}); };
  }, [picking]);
  return {
    outline: outline.box, leave,
    hover(point: Point) { over.current = true; hovering.push(point); },
    select(point: Point) { invoke('inspector.pick', { action: 'select', ...at(point) }).catch(failedPick); onEnd?.(); },
  };
}
