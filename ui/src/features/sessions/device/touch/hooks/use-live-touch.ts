import { useEffect, useRef, useState } from 'react';
import { ask, invoke } from '../../../../../shared/runner/model/runner';
import { ASK_AGAIN_MS } from '../constants/use-live-touch.constants.ts';
import type { Point } from '../types/device-input.types';
import { latestPerFrame } from '../model/latest-per-frame';

/** Touch that follows the pointer while it happens (down, move and up), where the device takes it. `onFail` hears that it stopped taking it. */
export function useLiveTouch({ sessionId, interactive, onFail }: { sessionId: string; interactive: boolean; onFail: () => void }) {
  const available = useRef(false);
  const missed = useRef(false);
  const chain = useRef<Promise<unknown>>(Promise.resolve());
  const [asked, setAsked] = useState(0);
  // biome-ignore lint/correctness/useExhaustiveDependencies: asks again only when the device becomes interactive or a touch did not reach it.
  useEffect(() => {
    available.current = false;
    missed.current = false;
    if (!interactive) return;
    let current = true;
    // A picture that has just come back takes touch again: one that failed meanwhile does not leave the device slow for good.
    const timer = window.setTimeout(() => ask<{ liveTouch?: boolean }>('device.capabilities', { sessionId, open: true }).then(result => { if (current) available.current = result.liveTouch === true; }, () => { missed.current = true; }), asked ? ASK_AGAIN_MS : 0);
    return () => { current = false; clearTimeout(timer); };
  }, [interactive, sessionId, asked]);
  const touch = (phase: 'down' | 'move' | 'up' | 'cancel', point: Point) => {
    const request = chain.current.then(() => invoke('device.touch', { sessionId, phase, ...point }));
    chain.current = request.catch(() => {});
    return request;
  };
  const failed = () => { available.current = false; setAsked(count => count + 1); onFail(); };
  /** A device that was still coming back when it was asked, or whose answer failed, is asked again by the next press. */
  const recheck = () => { if (asked || missed.current) setAsked(count => count + 1); };
  // The frame loop lives across renders: it always moves with the values of the last one.
  const move = useRef((_: Point) => Promise.resolve<unknown>(undefined));
  move.current = point => touch('move', point).catch(failed);
  const [moves] = useState(() => latestPerFrame((point: Point) => move.current(point)));
  useEffect(() => () => moves.stop(), [moves]);
  return { available, touch, failed, recheck, moves };
}
