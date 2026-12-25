// @ts-check

/** Opens `server` on a free port that only this computer reaches. @param {import('node:net').Server} server @returns {Promise<number>} the port */
export const listenLocal = server => new Promise((resolve, reject) => {
  server.once('error', reject);
  server.listen(0, '127.0.0.1', () => resolve(/** @type {import('node:net').AddressInfo} */ (server.address()).port));
});
