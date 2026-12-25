// @ts-check
/** @typedef {{ x: number, y: number }} Point */
/** @typedef {{ x: number, y: number, w: number, h: number }} Rect */

export const centreOf = (/** @type {Rect} */ rect) => ({ x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 });
export const within = (/** @type {Point} */ point, /** @type {Rect} */ rect) => point.x >= rect.x && point.x <= rect.x + rect.w && point.y >= rect.y && point.y <= rect.y + rect.h;
export const distance = (/** @type {Rect} */ rect, /** @type {Point} */ from) => Math.hypot(centreOf(rect).x - from.x, centreOf(rect).y - from.y);
