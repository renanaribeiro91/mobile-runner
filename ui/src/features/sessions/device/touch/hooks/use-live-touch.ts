import { useEffect, useRef, useState } from 'react';
import { invoke } from '../../../../../shared/runner/model/runner';
import type { Point } from '../types/device-input.types';
import { latestPerFrame } from '../model/latest-per-frame';

/** Touch that follows the pointer while it happens (down, move and up), where the device takes it. `onFail` hears that it stopped taking it. */
export function useLiveTouch({ sessionId, interactive, ios, onFail }: { sessionId: string; interactive: boolean; ios: boolean; onFail: () => void }) {
  const available = useRef(false);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  // biome-ignore lint/correctness/useExhaustiveDependencies: asks again only when the device becomes interactive.
  useEffect(() => {
    available.current = false;
    if (!interactive || ios) return;
    let current = true;
    invoke('device.capabilities', { sessionId, open: true }).then(result => { if (current) available.current = (result as { liveTouch?: boolean }).liveTouch === true; }, () => {});
    return () => { current = false; };
  }, [interactive, ios, sessionId]);
  const touch = (phase: 'down' | 'move' | 'up' | 'cancel', point: Point) => {
    const request = chain.current.then(() => invoke('device.touch', { sessionId, phase, ...point }));
    chain.current = request.catch(() => {});
    return request;
  };
  const failed = () => { available.current = false; onFail(); };
  // The frame loop lives across renders: it always moves with the values of the last one.
  const move = useRef((_: Point) => Promise.resolve<unknown>(undefined));
  move.current = point => touch('move', point).catch(failed);
  const [moves] = useState(() => latestPerFrame((point: Point) => move.current(point)));
  useEffect(() => () => moves.stop(), [moves]);
  return { available, touch, failed, moves };
}
