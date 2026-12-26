// @ts-check
import { isRunning } from '../../../../shared/domain/sessions/states/session-states.mjs';

/**
 * The device answers again after being lost: its control starts from nothing, the window's screen restarts when it was watching and the window is told.
 * Every wait can outlive the session, so each step looks again: a session that stopped meanwhile gets no new control and no new stream.
 * @param {{ live: (sessionId: string) => any, stopScreen: (sessionId: string) => void, releasePrepared: (sessionId: string) => Promise<unknown> | undefined,
 *   drop: (sessionId: string) => Promise<unknown>, prepare: (sessionId: string, platform: string, device: string) => void, wantsScreen: (sessionId: string) => boolean,
 *   beginScreen: (sessionId: string, live: any) => Promise<unknown>, notify: (sessionId: string) => void }} deps
 */
export function createDeviceReconnect({ live, stopScreen, releasePrepared, drop, prepare, wantsScreen, beginScreen, notify }) {
  const active = (/** @type {string} */ sessionId) => {
    const found = live(sessionId);
    return found?.device?.id && isRunning(found) ? found : null;
  };
  return async function reconnectDevice(/** @type {string} */ sessionId) {
    if (!active(sessionId)) return;
    stopScreen(sessionId);
    await releasePrepared(sessionId)?.catch(() => {});
    await drop(sessionId);
    const current = active(sessionId);
    if (!current) return;
    prepare(sessionId, current.platform, current.device.id);
    if (wantsScreen(sessionId)) await beginScreen(sessionId, current).catch(() => {});
    if (!active(sessionId)) { stopScreen(sessionId); await releasePrepared(sessionId)?.catch(() => {}); await drop(sessionId); return; }
    notify(sessionId);
  };
}
