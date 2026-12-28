// @ts-check
import { createServer } from 'node:net';

/**
 * Makes a port of a phone reachable as a port on this computer's loopback: every connection to it is piped to a fresh stream to the phone (`open()`).
 * The WebDriverAgent client then talks plain HTTP to 127.0.0.1 as it does for a Simulator. Only this side listens on loopback; the agent on the phone itself listens on all of the phone's interfaces.
 * @param {{ open: () => Promise<import('node:net').Socket> }} deps
 * @returns {Promise<{ port: number, failure: () => any, close: () => Promise<void> }>}
 */
export function createPortForward({ open }) {
  const live = new Set();
  /** @type {any} */
  let lastFailure;
  const server = createServer(local => {
    live.add(local);
    // Whoever uses the phone keeps the process open, not the bridge: adb never hangs up by itself.
    local.unref();
    local.once('close', () => live.delete(local));
    local.pause();
    // Whoever asked may give up before the phone answers.
    local.on('error', () => {});
    open().then(remote => {
      if (local.destroyed) { remote.on('error', () => {}); remote.destroy(); return; }
      live.add(remote);
      remote.unref();
      remote.once('close', () => { live.delete(remote); local.destroy(); });
      local.once('close', () => remote.destroy());
      remote.on('error', () => local.destroy()); local.on('error', () => remote.destroy());
      // adb confirms every piece it receives with a tiny message: held back, each one delays the next picture.
      local.setNoDelay(true); remote.setNoDelay(true);
      local.pipe(remote); remote.pipe(local);
      local.resume();
    }, error => { lastFailure = error; local.destroy(); });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.unref();
    server.listen(0, '127.0.0.1', () => resolve({
      port: /** @type {import('node:net').AddressInfo} */ (server.address()).port,
      /** Why the phone could not be reached the last time, when it could not (the cable is out, nothing listens). */
      failure: () => lastFailure,
      close: () => new Promise(done => { for (const socket of live) socket.destroy(); server.close(() => done(undefined)); }),
    }));
  });
}
