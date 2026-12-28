import { useEffect, useRef, type RefObject, type WheelEvent } from 'react';
import { EDGE_SHARE, FIRST_MOVE_SHARE, LINE_PX, STILL_MS } from '../constants/use-wheel-finger.constants.ts';
import type { Point } from '../types/device-input.types';
import type { useLiveTouch } from './use-live-touch';

/** The wheel as a finger that drags the screen as far as the wheel turns, while it turns. */
export function useWheelFinger({ live, size }: { live: ReturnType<typeof useLiveTouch>; size: RefObject<{ height: number } | null> }) {
  const finger = useRef<Point | null>(null);
  const still = useRef(0);
  function lift() {
    clearTimeout(still.current);
    const at = finger.current; finger.current = null;
    if (!at) return;
    live.moves.stop();
    live.touch('up', at).catch(live.failed);
  }
  function drag(event: WheelEvent<HTMLCanvasElement>, point: Point, height: number) {
    const shown = event.currentTarget.clientHeight || height;
    const turned = event.deltaY * (event.deltaMode ? LINE_PX : 1) * height / shown;
    if (!turned) return;
    const edge = height * EDGE_SHARE, first = !finger.current;
    // With the pointer at the edge the finger starts further in: there it has room to move either way and is not the system's.
    if (!finger.current) { finger.current = { x: point.x, y: Math.round(Math.min(height - edge * 2, Math.max(edge * 2, point.y))) }; live.touch('down', finger.current).catch(live.failed); }
    // The first move is already a drag: a wheel barely turned would otherwise be a tap where the pointer is.
    const far = first ? Math.sign(turned) * Math.max(Math.abs(turned), height * FIRST_MOVE_SHARE) : turned;
    const y = finger.current.y - far;
    finger.current = { x: point.x, y: Math.round(Math.min(height - edge, Math.max(edge, y))) };
    live.moves.push(finger.current);
    clearTimeout(still.current);
    // At the end of the screen the finger goes back to the pointer to keep on dragging.
    if (y <= edge || y >= height - edge) lift();
    // Lifted only after standing still, so the device adds no fling of its own to the wheel's.
    else still.current = window.setTimeout(lift, STILL_MS);
  }
  // biome-ignore lint/correctness/useExhaustiveDependencies: only leaving the screen matters.
  useEffect(() => lift, []);
  return { drag: (event: WheelEvent<HTMLCanvasElement>, point: Point) => { if (size.current) drag(event, point, size.current.height); }, lift };
}
