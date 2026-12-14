// @ts-check
/** Loads of the app's page within this span, and how many of them, that mean it is reloading on its own rather than being used. */
export const RELOAD_WINDOW_MS = 10_000;
export const RELOAD_LIMIT = 6;

/**
 * Follows the loads of the app's page and says once per burst when it reloads on its own (an app that never opens).
 * A burst ends after a quiet window; the next one is reported again.
 */
export function createReloadWatch({ windowMs = RELOAD_WINDOW_MS, limit = RELOAD_LIMIT } = {}) {
  /** @type {number[]} */
  let loads = [];
  let reported = false;
  return {
    /** @param {number} at @returns {number | null} the number of loads in the window, when this load makes it a loop not yet reported */
    load(at) {
      if (loads.length && at - loads[loads.length - 1] > windowMs) reported = false;
      loads = [...loads.filter(time => at - time <= windowMs), at];
      if (reported || loads.length < limit) return null;
      reported = true;
      return loads.length;
    },
  };
}
