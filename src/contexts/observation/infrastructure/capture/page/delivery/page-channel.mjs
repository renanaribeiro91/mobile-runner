// @ts-check
import { createListeners } from '../../../../../../shared/domain/events/listeners.mjs';
/**
 * One connection to a page, shared by whoever needs it (the collector that records, the controller that acts): everyone sends
 * through `command` and every subscriber sees every event. A WebKit page may take only one inspector, so nobody opens a second.
 * @param {(method: string, params?: object) => Promise<any>} command
 */
export function createPageChannel(command) {
  /** @type {ReturnType<typeof createListeners<[method: string, params: any]>>} */
  const subscribers = createListeners();
  return {
    command,
    /** @param {(method: string, params: any) => void} handler @returns {() => void} */
    subscribe: subscribers.add,
    /** @param {string} method @param {any} params */
    dispatch: subscribers.tell,
  };
}
