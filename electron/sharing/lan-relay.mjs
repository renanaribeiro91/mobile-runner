// @ts-check
import net from 'node:net';
import { hearPhones } from '../../src/contexts/devices/infrastructure/android/wireless/wireless-announcements.mjs';
import { ALIVE_MS, UNCLAIMED_MS } from './lan-relay.constants.mjs';

/**
 * Main's half of the core's LAN bridge (src/contexts/device-route/infrastructure/lan/lan-bridge.mjs): connects to a device on the local network as this app, which is
 * the identity the person allowed in Local Network settings, and offers that connection to the core on a one-time loopback port. Only IP addresses
 * and valid ports are accepted; the answer carries the system's error code when the device cannot be reached.
 * It also asks the network which Android phones are there (`lan.hear`).
 * @param {any} message @param {{ core: { postMessage: (message: object) => void }, hear?: typeof hearPhones }} deps
 */
export function handleLanConnect(message, { core, hear = hearPhones }) {
  if (!['lan.connect', 'lan.hear'].includes(message?.channel) || typeof message.id !== 'string') return false;
  const { host, port, timeoutMs = 2000, localAddress } = message.payload ?? {};
  const reply = (/** @type {object} */ answer) => { try { core.postMessage({ id: message.id, channel: 'lan.connected', ...answer }); } catch { /* the core is going away */ } };
  if (message.channel === 'lan.hear') { void hear().then(heard => reply({ ok: true, heard }), () => reply({ ok: false })); return true; }
  const valid = net.isIP(host) && Number.isInteger(port) && port > 0 && port < 65536 && (localAddress === undefined || net.isIP(localAddress)) && Number.isFinite(timeoutMs);
  if (!valid) { reply({ ok: false, error: { code: 'EINVAL' } }); return true; }
  const remote = net.connect({ host, port, ...(localAddress ? { localAddress } : {}) });
  const timer = setTimeout(() => remote.destroy(Object.assign(new Error('timeout'), { code: 'ETIMEDOUT' })), Math.min(Math.max(timeoutMs, 500), 30000));
  remote.once('error', error => { clearTimeout(timer); remote.destroy(); reply({ ok: false, error: { code: /** @type {any} */ (error).code ?? 'ECONNREFUSED' } }); });
  remote.once('connect', () => {
    clearTimeout(timer);
    remote.removeAllListeners('error');
    remote.on('error', () => {});
    remote.setNoDelay(true);
    // A device that leaves the Wi-Fi says nothing, and who uses this only talks to loopback: asked here, its absence ends the connection in seconds.
    remote.setKeepAlive(true, ALIVE_MS);
    remote.pause();
    const server = net.createServer(local => {
      clearTimeout(unclaimed);
      server.close();
      local.on('error', () => remote.destroy()); remote.on('error', () => local.destroy());
      local.once('close', () => remote.destroy()); remote.once('close', () => local.destroy());
      local.setNoDelay(true);
      local.pipe(remote); remote.pipe(local);
    });
    server.maxConnections = 1;
    const unclaimed = setTimeout(() => { server.close(); remote.destroy(); }, UNCLAIMED_MS);
    remote.once('close', () => { clearTimeout(unclaimed); server.close(); });
    server.once('error', () => { clearTimeout(unclaimed); remote.destroy(); reply({ ok: false, error: { code: 'ECONNREFUSED' } }); });
    server.listen(0, '127.0.0.1', () => reply({ ok: true, port: /** @type {import('node:net').AddressInfo} */ (server.address()).port }));
  });
  return true;
}
