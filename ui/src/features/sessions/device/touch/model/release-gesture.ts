import { PATH_MAX_MS, PATH_SAMPLES, TAP_SLOP } from '../constants/use-device-press.constants.ts';
import type { Point, Input } from '../types/device-input.types';
import type { Press } from '../types/use-device-press.types';

/** What a released press does on a device that does not follow the pointer: a tap, or the whole path of the swipe with its own speed (a slower one than PATH_MAX_MS is sped up to it). */
export function releaseGesture(gesture: Press, end: Point, now: number): Input {
  const moved = Math.hypot(end.x - gesture.start.x, end.y - gesture.start.y);
  if (moved < TAP_SLOP) return { action: 'tap', x: gesture.start.x, y: gesture.start.y };
  const elapsed = Math.max(50, Math.round(now - gesture.at));
  const squeeze = Math.min(1, PATH_MAX_MS / elapsed);
  const stride = Math.ceil(gesture.path.length / PATH_SAMPLES);
  const kept = gesture.path.filter((_, at) => at % stride === 0);
  const path = [...kept, { ...end, t: elapsed }].map(point => ({ x: point.x, y: point.y, t: Math.round(point.t * squeeze) }));
  return { action: 'swipe', x: gesture.start.x, y: gesture.start.y, x2: end.x, y2: end.y, durationMs: Math.max(50, Math.round(elapsed * squeeze)), path };
}
