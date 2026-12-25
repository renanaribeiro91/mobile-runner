import { useEffect, useRef, type PointerEvent, type RefObject } from 'react';
import { invoke } from '../../../../shared/runner/runner';
import type { Input, Point, Timed } from '../model/device-input';

type Press = { start: Point; last: Point; at: number; live: boolean; path: Timed[] };
/** The path the person drew is replayed whole, as fast as they made it, up to this long and with this many samples. */
const PATH_MAX_MS = 1500;
const PATH_SAMPLES = 48;
const PATH_STEP = 4;
const TAP_SLOP = 12;
const TRAIL_POINTS = 240;
type Options = { sessionId: string; interactive: boolean; ios: boolean; toDevice: (event: { clientX: number; clientY: number }) => Point | null; send: (input: Input) => void };

/** Pressing and dragging on the picture, on the device: followed live where it can be, sent whole when released where it cannot. */
export function useDevicePress({ sessionId, interactive, ios, toDevice, send }: Options) {
  // A press follows the pointer on the device while the device takes live touch (down, move and up as they happen); otherwise the gesture is sent when the pointer is released, with the path drawn meanwhile.
  const press = useRef<Press | null>(null);
  const liveTouch = useRef(false);
  const touchChain = useRef<Promise<unknown>>(Promise.resolve());
  const moveFrame = useRef(0);
  const moveBusy = useRef(false);
  const moveNext = useRef<Point | null>(null);
  const trailLine = useRef<SVGPolylineElement>(null);
  const trailPoints = useRef<Point[]>([]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: asks again only when the device becomes interactive.
  useEffect(() => {
    liveTouch.current = false;
    if (!interactive || ios) return;
    let current = true;
    invoke('device.capabilities', { sessionId, open: true }).then(result => { if (current) liveTouch.current = (result as { liveTouch?: boolean }).liveTouch === true; }, () => {});
    return () => { current = false; };
  }, [interactive, ios, sessionId]);
  useEffect(() => () => cancelAnimationFrame(moveFrame.current), []);
  const touch = (phase: 'down' | 'move' | 'up' | 'cancel', point: Point) => {
    const request = touchChain.current.then(() => invoke('device.touch', { sessionId, phase, ...point }));
    touchChain.current = request.catch(() => {});
    return request;
  };
  // A device that stops taking live touch keeps working: the press that was in flight is sent whole when released, and the next ones too.
  const liveFailed = () => { liveTouch.current = false; if (press.current) press.current.live = false; };
  const showTrail = () => trailLine.current?.setAttribute('points', trailPoints.current.map(point => `${point.x},${point.y}`).join(' '));
  const endTrail = () => { trailPoints.current = []; showTrail(); };
  const stopMoves = () => { cancelAnimationFrame(moveFrame.current); moveFrame.current = 0; moveNext.current = null; };
  function flushMove() {
    moveFrame.current = 0;
    const point = moveNext.current;
    if (!point || moveBusy.current) return;
    moveNext.current = null; moveBusy.current = true;
    touch('move', point).catch(liveFailed).finally(() => {
      moveBusy.current = false;
      if (moveNext.current && !moveFrame.current) moveFrame.current = requestAnimationFrame(flushMove);
    });
  }
  function followPress(gesture: Press, event: PointerEvent<HTMLCanvasElement>) {
    const point = toDevice(event); if (!point) return;
    gesture.last = point;
    const sampled = gesture.path[gesture.path.length - 1];
    if (!gesture.live && Math.hypot(point.x - sampled.x, point.y - sampled.y) >= PATH_STEP) gesture.path.push({ ...point, t: Math.round(performance.now() - gesture.at) });
    if (gesture.live) {
      // One move in flight at most: while it is answered only the newest point waits.
      moveNext.current = point;
      if (!moveFrame.current) moveFrame.current = requestAnimationFrame(flushMove);
      return;
    }
    if (Math.hypot(point.x - gesture.start.x, point.y - gesture.start.y) < TAP_SLOP) return;
    trailPoints.current = [...trailPoints.current.slice(-TRAIL_POINTS), point];
    showTrail();
  }
  /** What a released press does on a device that does not follow the pointer: a tap, or the whole path of the swipe with its own speed (a slower one than PATH_MAX_MS is sped up to it). */
  function releaseGesture(gesture: Press, end: Point) {
    const moved = Math.hypot(end.x - gesture.start.x, end.y - gesture.start.y);
    if (moved < TAP_SLOP) { send({ action: 'tap', x: gesture.start.x, y: gesture.start.y }); return; }
    const elapsed = Math.max(50, Math.round(performance.now() - gesture.at));
    const squeeze = Math.min(1, PATH_MAX_MS / elapsed);
    const stride = Math.ceil(gesture.path.length / PATH_SAMPLES);
    const kept = gesture.path.filter((_, at) => at % stride === 0);
    const path = [...kept, { ...end, t: elapsed }].map(point => ({ x: point.x, y: point.y, t: Math.round(point.t * squeeze) }));
    send({ action: 'swipe', x: gesture.start.x, y: gesture.start.y, x2: end.x, y2: end.y, durationMs: Math.max(50, Math.round(elapsed * squeeze)), path });
  }
  function end(event: PointerEvent<HTMLCanvasElement>) {
    const gesture = press.current; press.current = null;
    stopMoves(); endTrail();
    if (!gesture) return;
    const released = toDevice(event) ?? gesture.last;
    if (!gesture.live) { releaseGesture(gesture, released); return; }
    touch('up', released).catch(() => { liveTouch.current = false; releaseGesture(gesture, released); });
  }
  function cancel() {
    const gesture = press.current; press.current = null;
    stopMoves(); endTrail();
    if (gesture?.live) void touch('cancel', gesture.last).catch(() => {});
  }
  function begin(event: PointerEvent<HTMLCanvasElement>) {
    const point = toDevice(event); if (!point) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const live = liveTouch.current;
    press.current = { start: point, last: point, at: performance.now(), live, path: [{ ...point, t: 0 }] };
    trailPoints.current = [point];
    if (live) touch('down', point).catch(liveFailed);
  }
  return { trailLine: trailLine as RefObject<SVGPolylineElement | null>, begin, end, cancel, /** @returns whether a press is under way and took the move. */ follow(event: PointerEvent<HTMLCanvasElement>) { if (!press.current) return false; followPress(press.current, event); return true; } };
}
