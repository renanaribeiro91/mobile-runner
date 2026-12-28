// @ts-check
import { evaluate } from '../page/page-reading.mjs';

/**
 * Runs inside the page (sent as text, so it sees nothing of this module): the element on top at a point of the device's picture, through open shadow roots and frames of the same origin.
 * The picture may have any size: its width against the page's own screen says how many of its pixels each CSS pixel takes. Answers in text, which every page agent hands back in one trip.
 */
function elementAt(/** @type {number} */ x, /** @type {number} */ y, /** @type {number} */ width, /** @type {number} */ height) {
  const side = width > height ? Math.max(screen.width, screen.height) : Math.min(screen.width, screen.height);
  const scale = (width && side ? width / side : window.devicePixelRatio) || 1;
  const at = { x: x / scale, y: y / scale }, inner = { left: 0, top: 0 };
  let root = /** @type {Document | ShadowRoot} */ (document), hit = null;
  for (;;) {
    const found = /** @type {any} */ (root.elementFromPoint(at.x - inner.left, at.y - inner.top));
    if (!found || found === hit) break;
    hit = found;
    if (hit.shadowRoot) { root = hit.shadowRoot; continue; }
    let frame = null;
    try { frame = hit.contentDocument; } catch (_e) { /* a frame of another origin is as far as the page sees */ }
    if (!frame) break;
    const place = hit.getBoundingClientRect();
    inner.left += place.left + hit.clientLeft; inner.top += place.top + hit.clientTop; root = frame;
  }
  if (!hit) return JSON.stringify({ at });
  const box = hit.getBoundingClientRect(), classes = typeof hit.className === 'string' ? hit.className.trim().split(/\s+/).filter(Boolean).slice(0, 3) : [];
  return JSON.stringify({ at, name: [hit.tagName.toLowerCase() + (hit.id ? '#' + hit.id : '')].concat(classes).join('.').slice(0, 80), width: Math.round(box.width), height: Math.round(box.height),
    box: { x: (box.left + inner.left) * scale, y: (box.top + inner.top) * scale, w: box.width * scale, h: box.height * scale } });
}

/** @typedef {{ at: { x: number, y: number }, name?: string, width?: number, height?: number, box?: { x: number, y: number, w: number, h: number } }} Found */
/** The element under a point of the picture: where the point is on the page, and the element's name, size and place on the picture. One trip to the page. @param {import('../../../infrastructure/inspector/connection/hub.mjs').PageLink} link @param {{ x: number, y: number, width: number, height: number }} point @returns {Promise<Found>} */
export const findElementAt = async (link, { x, y, width, height }) => JSON.parse(await evaluate(link, `(${elementAt})(${x}, ${y}, ${width}, ${height})`));
