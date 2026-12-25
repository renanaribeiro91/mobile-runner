// @ts-check
import { errorMessages } from '../../../../shared/domain/errors/error-messages.mjs';

const RETRY_MS = [500, 1000, 2000, 4000, 5000];
/** A device that is there and still gives no picture this many times in a row has a cause the person must see; it is tried again all the same. */
export const TRIES = 3;
/** What only the person can solve: said at the first time. */
const CAUSES = new Set(['IPHONE_CABLE_PERMISSION', 'IPHONE_CABLE_SAME_NAME']);

/** How long to wait before a picture that ended is opened again, longer after each failure in a row. @param {number} failures */
export const retryIn = failures => RETRY_MS[Math.min(failures, RETRY_MS.length - 1)];

/** Why there is no picture, in words for the person. @param {string} [reason] @param {string} [detail] */
export const pictureCause = (reason, detail) => `${/** @type {Record<string, string>} */ (errorMessages)[reason ?? ''] ?? errorMessages.SCREEN_STREAM_FAILED}${detail ? ` Motivo: ${detail}.` : ''}`;

/** What the window is told while the picture comes back: the cause only when it repeats or only the person solves it. @param {number} failures @param {{ reason?: string, detail?: string }} ending */
export const lostFrame = (failures, { reason, detail }) => ({ kind: 'lost', ...(failures >= TRIES || CAUSES.has(reason ?? '') ? { text: pictureCause(reason, detail) } : {}) });
