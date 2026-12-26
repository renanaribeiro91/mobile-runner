// @ts-check
import { errorMessages } from '../../../../../shared/domain/errors/error-messages.mjs';
import { RETRY_MS, TRIES, CAUSES } from './picture-retries.constants.mjs';

/** How long to wait before a picture that ended is opened again, longer after each failure in a row. @param {number} failures */
export const retryIn = failures => RETRY_MS[Math.min(failures, RETRY_MS.length - 1)];

/** Why there is no picture, in words for the person. @param {string} [reason] @param {string} [detail] */
export const pictureCause = (reason, detail) => `${/** @type {Record<string, string>} */ (errorMessages)[reason ?? ''] ?? errorMessages.SCREEN_STREAM_FAILED}${detail ? ` Motivo: ${detail}.` : ''}`;

/** What the window is told while the picture comes back: the cause only when it repeats or only the person solves it. @param {number} failures @param {{ reason?: string, detail?: string }} ending */
export const lostFrame = (failures, { reason, detail }) => ({ kind: 'lost', ...(failures >= TRIES || CAUSES.has(reason ?? '') ? { text: pictureCause(reason, detail) } : {}) });
