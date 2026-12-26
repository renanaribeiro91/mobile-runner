// @ts-check
import { SYSTEM_EDGE } from './screen-geometry.constants.mjs';

/** @typedef {{ x: number, y: number }} Point */
/** @typedef {{ x: number, y: number, w: number, h: number }} Rect */

export const centreOf = (/** @type {Rect} */ rect) => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });
export const within = (/** @type {Point} */ point, /** @type {Rect} */ rect) => point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
export const distance = (/** @type {Rect} */ rect, /** @type {Point} */ from) => Math.hypot(centreOf(rect).x - from.x, centreOf(rect).y - from.y);
/** Where a touch on an element goes: its center, in whole pixels. */
export const centerOf = (/** @type {{ rect: Rect }} */ entry) => { const { x, y } = centreOf(entry.rect); return { x: Math.round(x), y: Math.round(y) }; };

/** The movement moved, then cut, to fit between the two edges of a screen `length` long. @param {number} from @param {number} to @param {number} length */
function offEdges(from, to, length) {
  const low = length * SYSTEM_EDGE, high = length - low;
  const shift = Math.max(low - Math.min(from, to), 0) || Math.min(high - Math.max(from, to), 0);
  const fit = (/** @type {number} */ value) => Math.min(Math.max(value + shift, low), high);
  return [fit(from), fit(to)];
}

/**
 * The two ends of a finger movement that moves a container (or the screen) the way `finger` goes, `amount` being the share of its length.
 * `size`, `middle` and `screen` are in the same unit as the result. The movement stays off the edges of the screen, where the system reads its own gestures (Home, back, notifications).
 * @param {{ size: { w: number, h: number }, middle: { x: number, y: number }, finger: string, amount?: number, screen: { w: number, h: number } }} geometry
 */
export function glidePoints({ size, middle, finger, amount = 0.5, screen }) {
  const sideways = finger === 'left' || finger === 'right';
  const length = Math.round(amount * (sideways ? size.w : size.h));
  const sign = finger === 'down' || finger === 'right' ? 1 : -1;
  const [dx, dy] = sideways ? [sign * length / 2, 0] : [0, sign * length / 2];
  const [x, x2] = sideways ? offEdges(middle.x - dx, middle.x + dx, screen.w) : [middle.x, middle.x];
  const [y, y2] = sideways ? [middle.y, middle.y] : offEdges(middle.y - dy, middle.y + dy, screen.h);
  return { x: Math.round(x), y: Math.round(y), x2: Math.round(x2), y2: Math.round(y2) };
}
