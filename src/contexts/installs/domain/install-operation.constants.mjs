// @ts-check
/** The steps an install goes through, in order; a file skips BUILDING. */
export const ACTIVE_ORDER = Object.freeze(['QUEUED', 'PREPARING', 'BUILDING', 'INSTALLING', 'VALIDATING']);
export const ACTIVE_STATES = Object.freeze(new Set(ACTIVE_ORDER));
/** UNKNOWN: the Runner restarted while it ran, so nobody knows how it ended. */
export const FINAL_STATES = Object.freeze(new Set(['DONE', 'FAILED', 'CANCELLED', 'UNKNOWN']));
/** After these the app is on its way to the device: asking to stop would only leave it half done. */
export const CANCELLABLE_STATES = Object.freeze(new Set(['QUEUED', 'PREPARING', 'BUILDING', 'VALIDATING']));
export const LOG_LIMIT = 200;
