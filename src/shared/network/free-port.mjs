// @ts-check
import { createServer } from 'node:net';
import { listenLocal } from './listen-local.mjs';

/** A port of this computer nobody uses now. @returns {Promise<number>} */
export async function freePort() {
  const server = createServer();
  const port = await listenLocal(server);
  await new Promise(resolve => { server.close(resolve); });
  return port;
}
