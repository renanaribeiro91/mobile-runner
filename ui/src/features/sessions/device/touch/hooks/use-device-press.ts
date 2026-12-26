import { useRef, type PointerEvent, type RefObject } from 'react';
import type { Point } from '../types/device-input.types';
import { releaseGesture } from '../model/release-gesture';
import { PATH_STEP, TAP_SLOP, TRAIL_POINTS } from '../constants/use-device-press.constants.ts';
import type { Press, Options } from '../types/use-device-press.types';
import { useLiveTouch } from './use-live-touch';

/** The line drawn over the picture while a swipe is under way. */
function useDragTrail() {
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

/** Pressing and dragging on the picture, on the device: followed live where it can be, sent whole when released where it cannot. */
export function useDevicePress({ sessionId, interactive, ios, toDevice, send }: Options) {
  // A press follows the pointer on the device while the device takes live touch; otherwise the gesture is sent when the pointer is released, with the path drawn meanwhile.
  const press = useRef<Press | null>(null);
  const trail = useDragTrail();
  // A device that stops taking live touch keeps working: the press that was in flight is sent whole when released, and the next ones too.
  const live = useLiveTouch({ sessionId, interactive, ios, onFail: () => { if (press.current) press.current.live = false; } });
  function followPress(gesture: Press, event: PointerEvent<HTMLCanvasElement>) {
    const point = toDevice(event); if (!point) return;
    gesture.last = point;
    if (gesture.live) { live.moves.push(point); return; }
    const sampled = gesture.path[gesture.path.length - 1];
    if (Math.hypot(point.x - sampled.x, point.y - sampled.y) >= PATH_STEP) gesture.path.push({ ...point, t: Math.round(performance.now() - gesture.at) });
    if (Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) < TAP_SLOP) return;
    trail.add(point);
  }
  /** Takes the press under way, leaving nothing of it on screen or waiting to be sent. */
  function take() {
    const gesture = press.current; press.current = null;
    live.moves.stop(); trail.end();
    return gesture;
  }
  function end(event: PointerEvent<HTMLCanvasElement>) {
    const gesture = take();
    if (!gesture) return;
    const released = toDevice(event) ?? gesture.last;
    const whole = () => send(releaseGesture(gesture, released, performance.now()));
    if (!gesture.live) { whole(); return; }
    live.touch('up', released).catch(() => { live.available.current = false; whole(); });
  }
  function cancel() {
    const gesture = take();
    if (gesture?.live) void live.touch('cancel', gesture.last).catch(() => {});
  }
  function begin(event: PointerEvent<HTMLCanvasElement>) {
    const point = toDevice(event); if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    press.current = { start: point, last: point, at: performance.now(), live: live.available.current, path: [{ ...point, t: 0 }] };
    trail.start(point);
    if (press.current.live) live.touch('down', point).catch(live.failed);
  }
  return { trailLine: trail.line, begin, end, cancel, /** @returns whether a press is under way and took the move. */ follow(event: PointerEvent<HTMLCanvasElement>) { if (!press.current) return false; followPress(press.current, event); return true; } };
}
