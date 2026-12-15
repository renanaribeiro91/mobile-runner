// @ts-check
import { readFile, rename, rm } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { ownedPath, writePrivate } from './security/paths.mjs';

const FILE = 'installed-apps.json';
const KEEP = 200;
let queue = Promise.resolve();

/**
 * Which environment's app the Runner last put on a device under an app id. Two environments of a project that generate the same id replace each other on the device:
 * the previous environment is returned so the person is told. Environments with different ids never meet here.
 * @param {string} root @param {string} device @param {string} appId @param {string} environment @returns {Promise<string | undefined>}
 */
export function swapInstalledApp(root, device, appId, environment) {
  const done = queue.then(async () => {
    /** @type {Record<string, { environment: string, at: number }>} */
    const known = await readFile(path.join(root, FILE), 'utf8').then(text => JSON.parse(text), () => ({}));
    const key = `${device}|${appId}`;
    const previous = known[key]?.environment;
    known[key] = { environment, at: Date.now() };
    const kept = Object.fromEntries(Object.entries(known).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP));
    const temp = await writePrivate(root, `installed-apps-${randomUUID()}.tmp`, JSON.stringify(kept));
    await rename(temp, await ownedPath(root, FILE)).catch(async error => { await rm(temp, { force: true }); throw error; });
    return previous;
  });
  queue = done.then(() => {}, () => {});
  return done.catch(() => undefined);
}
