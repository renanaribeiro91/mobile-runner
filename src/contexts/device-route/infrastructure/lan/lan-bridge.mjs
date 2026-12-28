// @ts-check
import { randomUUID } from 'node:crypto';
import net from 'node:net';
import { HEAR_MS } from './lan-bridge.constants.mjs';

/**
 * macOS grants Local Network access per app identity, and the core runs in a helper process that Settings never lists, so the person cannot allow it:
 * a connection to a device on the local network is opened by Electron main (the app the person allowed) and handed back to the core over loopback.
 * `connect` has the signature of a plain TCP connect and fails with the same system error code main got (EHOSTUNREACH, ECONNREFUSED, ETIMEDOUT).
 * `hear` asks the local network for Android phones from there too.
 * @param {{ postMessage: (message: object) => void }} port
 */
export function createLanBridge(port) {
  /** @type {Map<string, { timer: ReturnType<typeof setTimeout>, settle: (message: any) => void }>} */
  const pending = new Map();
  return {
    /** @param {any} message */
    receive(message) {
      if (message?.channel !== 'lan.connected' || typeof message.id !== 'string') return false;
      const call = pending.get(message.id);
      if (call) { pending.delete(message.id); clearTimeout(call.timer); call.settle(message); }
      return true;
    },
    /** @param {{ again?: boolean }} [how] @returns {Promise<{ connect: { name: string, address: string }[], pairing: { name: string, address: string }[] }>} */
    hear({ again = false } = {}) {
      return new Promise(resolve => {
        const id = randomUUID(), none = { connect: [], pairing: [] };
        const timer = setTimeout(() => { pending.delete(id); resolve(none); }, HEAR_MS);
        pending.set(id, { timer, settle: message => resolve(message.heard ?? none) });
        try { port.postMessage({ id, channel: 'lan.hear', payload: { again } }); } catch { clearTimeout(timer); pending.delete(id); resolve(none); }
      });
    },
    /** @param {string} host @param {number} remotePort @param {number} timeoutMs @param {string} [localAddress] @returns {Promise<import('node:net').Socket>} */
    connect(host, remotePort, timeoutMs, localAddress) {
      return new Promise((resolve, reject) => {
        const id = randomUUID();
        const fail = (/** @type {string} */ code) => reject(Object.assign(new Error(code), { code }));
        const timer = setTimeout(() => { pending.delete(id); fail('ETIMEDOUT'); }, timeoutMs + 3000);
        pending.set(id, { timer, settle: message => {
          if (!message.ok) return fail(typeof message.error?.code === 'string' ? message.error.code : 'ECONNREFUSED');
          const socket = net.connect({ host: '127.0.0.1', port: message.port });
          socket.once('connect', () => { socket.removeAllListeners('error'); resolve(socket); });
          socket.once('error', error => { socket.destroy(); reject(error); });
        } });
        try { port.postMessage({ id, channel: 'lan.connect', payload: { host, port: remotePort, timeoutMs, ...(localAddress ? { localAddress } : {}) } }); }
        catch { clearTimeout(timer); pending.delete(id); fail('ECONNREFUSED'); }
      });
    },
  };
}
