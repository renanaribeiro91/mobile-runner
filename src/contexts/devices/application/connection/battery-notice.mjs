// @ts-check
import { lowBatteryText } from '../../domain/control/battery/battery.mjs';
import { READ_MS } from './battery-notice.constants.mjs';

/**
 * The battery of the phone a session uses: read for whoever asks, and told once in the session's log when it is about to run out. A phone that does not say is never a failure.
 * @param {{ read: (sessionId: string) => Promise<import('../../domain/control/battery/battery.mjs').Battery | undefined>, tell: (sessionId: string, text: string) => void, readMs?: number }} deps
 */
export function createBatteryNotice({ read, tell, readMs = READ_MS }) {
  /** @type {Set<string>} */
  const told = new Set();
  /** @param {string} sessionId */
  async function of(sessionId) {
    let timer;
    const late = new Promise(resolve => { timer = setTimeout(resolve, readMs, undefined); });
    const battery = await Promise.race([read(sessionId).catch(() => undefined), late]);
    clearTimeout(timer);
    if (!battery) return undefined;
    const warning = lowBatteryText(battery);
    return { ...battery, ...(warning ? { warning } : {}) };
  }
  /** @param {string} sessionId */
  async function check(sessionId) {
    if (told.has(sessionId)) return;
    told.add(sessionId);
    const battery = await of(sessionId);
    if (!battery) told.delete(sessionId);
    else if (battery.warning && told.has(sessionId)) tell(sessionId, battery.warning);
  }
  return { of, check, forget: (/** @type {string} */ sessionId) => { told.delete(sessionId); } };
}
