// @ts-check
import { startResolvingProxy } from '../../../src/contexts/device-route/infrastructure/dns/resolving-proxy.mjs';
import { PROBE_TIMEOUT_MS } from './app-ready.constants.mjs';
import { probeAppReady } from './probe.mjs';

/** APP_READY needs a real browser: only the window's process can open one, so the check runs here once per session. @param {{ BrowserWindow: any, answer: (child: any, message: object) => void }} deps */
export function createAppReadyCheck({ BrowserWindow, answer }) {
  const probed = new Set();
  // One tunnel serves every probe: they share a partition, so its proxy setting is shared too.
  /** @type {ReturnType<typeof startResolvingProxy> | undefined} */
  let tunnel;
  const proxy = () => tunnel ??= startResolvingProxy().catch(error => { tunnel = undefined; throw error; });
  return {
    clear: () => probed.clear(),
    note(/** @type {any} */ live, /** @type {any} */ child) {
      if (live.state !== 'RUNNING' || live.readiness !== 'HTTP_READY' || !live.serverUrl || probed.has(live.id)) return;
      probed.add(live.id);
      void probeAppReady({ url: live.serverUrl, timeoutMs: PROBE_TIMEOUT_MS }, { BrowserWindow, proxy })
        .then(result => answer(child, { id: `probe-${live.id}`, channel: 'session.appReady', payload: { sessionId: live.id, ...result } }));
    },
  };
}
