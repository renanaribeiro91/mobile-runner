// @ts-check
import { readFile, rm } from 'node:fs/promises';
import { rename } from '../../../shared/files/raw-fs.mjs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { ownedPath, writePrivate } from '../../../shared/files/owned-paths.mjs';
import { FILE, KEEP } from './installed-apps.constants.mjs';

let queue = Promise.resolve();

/** @typedef {{ environment: string, at: number, sha256?: string, stamp?: string }} Installed */

/** One entry per device, app id and Android user: two profiles of a phone hold two separate installs. */
const keyOf = (/** @type {string} */ device, /** @type {string} */ appId, /** @type {string | number | undefined} */ user) => `${device}|${appId}${user === undefined ? '' : `|${user}`}`;

// Missing or unreadable, nothing is known to be installed: the next session installs its app again and writes a good record.
const readKnown = async root => /** @type {Record<string, Installed>} */ (await readFile(path.join(root, FILE), 'utf8').then(text => JSON.parse(text)).then(known => known && typeof known === 'object' && !Array.isArray(known) ? known : {}).catch(() => ({})));

/** Changes the record of what is on the devices; writes are one at a time and a failure never reaches the caller. */
function update(root, change) {
  const done = queue.then(async () => {
    const known = await readKnown(root);
    const result = change(known);
    const kept = Object.fromEntries(Object.entries(known).sort((a, b) => b[1].at - a[1].at).slice(0, KEEP));
    const temp = await writePrivate(root, `installed-apps-${randomUUID()}.tmp`, JSON.stringify(kept));
    await rename(temp, await ownedPath(root, FILE)).catch(async error => { await rm(temp, { force: true }); throw error; });
    return result;
  });
  queue = done.then(() => {}, () => {});
  return done.catch(() => undefined);
}

/**
 * Which environment's app the Runner last put on a device under an app id, and which build it was (its digest). Two environments of a project that generate the same id replace each other on the device:
 * the previous environment is returned so the person is told. Environments with different ids never meet here.
 * `stamp` is what the device itself says about that install (Android's last update time): the build counts as still there only while the device says the same.
 * @param {string} root @param {string} device @param {string} appId @param {string} environment @param {string} [sha256] @param {{ user?: string | number, stamp?: string }} [install] @returns {Promise<string | undefined>}
 */
export function swapInstalledApp(root, device, appId, environment, sha256, { user, stamp } = {}) {
  const key = keyOf(device, appId, user);
  return update(root, known => {
    const previous = known[key]?.environment;
    known[key] = { environment, at: Date.now(), ...(sha256 ? { sha256 } : {}), ...(stamp ? { stamp } : {}) };
    return previous;
  });
}

/** The build the Runner last installed under this id on the device. @param {string} root @param {string} device @param {string} appId @param {string | number} [user] @returns {Promise<string | undefined>} */
export async function installedBuild(root, device, appId, user) {
  return (await readKnown(root))[keyOf(device, appId, user)]?.sha256;
}

/** What the device said about that install when the Runner made it. @param {string} root @param {string} device @param {string} appId @param {string | number} [user] @returns {Promise<string | undefined>} */
export async function installedStamp(root, device, appId, user) {
  return (await readKnown(root))[keyOf(device, appId, user)]?.stamp;
}

/** The app left the device: nothing recorded about it is true any more. */
export function dropInstalledApp(root, device, appId, user) {
  const key = keyOf(device, appId, user);
  return update(root, known => { delete known[key]; });
}

/** An install the Runner did not track (the Install screen) replaced the app: what was recorded no longer says what is on the device. */
export function forgetInstalledBuild(root, device, appId, user) {
  const key = keyOf(device, appId, user);
  return update(root, known => { if (known[key]) known[key] = { environment: known[key].environment, at: Date.now() }; });
}
