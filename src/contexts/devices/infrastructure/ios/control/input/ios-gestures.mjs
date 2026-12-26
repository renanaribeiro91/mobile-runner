// @ts-check
import { centerOf, glidePoints } from '../../../../domain/screen/facts/screen-geometry.mjs';
import { toPoints } from '../../../../domain/screen/tree/sources/wda-tree.mjs';
import { EDGE, EDGE_RISE, SWIPE_MS } from '../native/ios-native.constants.mjs';

/** The finger on an iPhone: places are asked in screen pixels and go to WebDriverAgent in points, by the screen scale it reports. */
export function createIosGestures() {
  /** @type {{ scale: number, w: number, h: number } | undefined} */
  let screenInfo;

  async function geometry(/** @type {any} */ client) {
    screenInfo = await client.screen();
    return screenInfo;
  }
  const scaleOf = async (/** @type {any} */ client) => (screenInfo ?? await geometry(client)).scale;
  const known = async (/** @type {any} */ client) => screenInfo ?? await geometry(client);

  async function pointOf(/** @type {any} */ client, /** @type {any} */ entry, /** @type {any} */ args) {
    if (entry) return centerOf(entry);
    if (args.at) return { x: args.at.x, y: args.at.y };
    const info = await known(client);
    return { x: Math.round(info.w * info.scale / 2), y: Math.round(info.h * info.scale / 2) };
  }
  const pt = (/** @type {{ x: number, y: number }} */ point, /** @type {number} */ scale) => ({ x: toPoints(point.x, scale), y: toPoints(point.y, scale) });

  /** One finger from `from` to `to` (screen pixels) in `moveMs`, after resting `holdMs`; `path` (`{ x, y, t }` in pixels) is the person's own path and replaces the straight line. A rise from the bottom edge is the Home gesture. */
  async function finger(/** @type {any} */ client, /** @type {{ x: number, y: number }} */ from, /** @type {{ x: number, y: number }} */ to, /** @type {{ holdMs?: number, moveMs: number, path?: any }} */ { holdMs = 0, moveMs, path }) {
    const scale = await scaleOf(client);
    const info = await known(client);
    const points = Array.isArray(path) && path.length > 1 ? path : [{ ...from, t: 0 }, ...(holdMs ? [{ ...from, t: holdMs }] : []), { ...to, t: holdMs + moveMs }];
    const [first, last] = [points[0], points[points.length - 1]];
    const height = info.h * scale;
    const rise = first.y - last.y;
    if (first.y >= height * (1 - EDGE) && rise >= height * EDGE_RISE && Math.abs(last.x - first.x) < rise) return client.pressButton('home');
    return client.gesture(points.map((/** @type {any} */ point) => ({ ...pt(point, scale), t: point.t })));
  }

  async function glide(/** @type {any} */ client, /** @type {any} */ entry, /** @type {any} */ args, /** @type {string} */ finger_) {
    const scale = await scaleOf(client);
    const info = await known(client);
    const size = entry ? { w: entry.rect.w, h: entry.rect.h } : { w: info.w * scale, h: info.h * scale };
    const path = glidePoints({ size, middle: await pointOf(client, entry, args), finger: finger_, amount: args.amount, screen: { w: info.w * scale, h: info.h * scale } });
    await client.gesture([{ ...pt({ x: path.x, y: path.y }, scale), t: 0 }, { ...pt({ x: path.x2, y: path.y2 }, scale), t: args.durationMs ?? SWIPE_MS }]);
  }

  return { geometry, known, scaleOf, pointOf, pt, finger, glide };
}
