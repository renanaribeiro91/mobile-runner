import { useRef, type RefObject } from 'react';
import type { Point } from '../types/device-input.types';
import { TRAIL_POINTS } from '../constants/use-device-press.constants.ts';

/** The line drawn over the picture while a swipe is under way. */
export function useDragTrail() {
  const line = useRef<SVGPolylineElement>(null);
  const points = useRef<Point[]>([]);
  const show = () => line.current?.setAttribute('points', points.current.map(point => `${point.x},${point.y}`).join(' '));
  return {
    line: line as RefObject<SVGPolylineElement | null>,
    start: (point: Point) => { points.current = [point]; },
    add: (point: Point) => { points.current = [...points.current.slice(-TRAIL_POINTS), point]; show(); },
    end: () => { points.current = []; show(); },
  };
}
