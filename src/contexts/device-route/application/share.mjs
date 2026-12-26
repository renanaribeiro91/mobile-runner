// @ts-check
import { shareTargetPort } from '../domain/share.mjs';
import { chooseDeviceHost } from '../infrastructure/host/device-host.mjs';
import { startShareProxy } from '../infrastructure/sharing/proxy/share-proxy.mjs';

/** Opt-in LAN sharing of running web sessions: one expiring proxy per session, closed with the session. */
export function createShares() {
  const active = new Map();
  // The pending start is stored synchronously, so two quick clicks never leave an unreachable proxy behind.
  const stop = async id => { const share = active.get(id); active.delete(id); await (await share?.catch(() => null))?.stop(); };
  return {
    // `isOpen` ties the link to the session: once it leaves RUNNING the proxy refuses everyone, even before stop.
    async start(session, isOpen = () => true) {
      const port = shareTargetPort(session);
      if (!active.has(session.id)) {
        const pending = chooseDeviceHost().then(choice => startShareProxy({ targetPort: port, isOpen, address: choice.bind, advertise: choice.host, compress: true,
          onExpire: () => { if (active.get(session.id) === pending) active.delete(session.id); } }));
        active.set(session.id, pending);
      }
      let share;
      try { share = await active.get(session.id); } catch (error) { active.delete(session.id); throw error; }
      const { url, qr, qrMs, expiresAt } = share;
      return { url, qr, qrMs, expiresAt };
    },
    stop,
    stopAll: () => Promise.all([...active.keys()].map(stop)),
  };
}
