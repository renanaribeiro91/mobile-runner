// @ts-check
import { MAX_AGE_MS } from './event-time.constants.mjs';

/** When something the page reported happened: the page sends events in batches and says how long ago each one was, because its clock is not the computer's. @param {{ age?: unknown }} event @param {number} [now] */
export function happenedAt({ age }, now = Date.now()) {
  return typeof age === 'number' && age > 0 && age < MAX_AGE_MS ? now - age : now;
}
