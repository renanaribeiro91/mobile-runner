// @ts-check
import { FILE, KEEP } from './installed-apps.constants.mjs';
import { createRecentRecord } from '../../../shared/files/content/recent-record.mjs';

/** @typedef {{ environment: string, at: number, sha256?: string, stamp?: string, kept?: boolean }} Installed */

/** One entry per device, app id and Android user: two profiles of a phone hold two separate installs. */
const keyOf = (/** @type {string} */ device, /** @type {string} */ appId, /** @type {string | number | undefined} */ user) => `${device}|${appId}${user === undefined ? '' : `|${user}`}`;


/** @type {ReturnType<typeof createRecentRecord<Installed>>} */
const { read: readKnown, update: change } = createRecentRecord({ file: FILE, keep: KEEP, at: entry => entry.at });
/** A failure to write never reaches the caller: the next session installs its app again and writes a good record. @param {string} root @param {(known: Record<string, Installed>) => any} edit */
const update = (root, edit) => change(root, edit).catch(() => undefined);

/**
 * Which environment's app the Runner last put on a device under an app id, and which build it was (its digest). Two environments of a project that generate the same id replace each other on the device:
 * the previous environment is returned so the person is told. Environments with different ids never meet here.
 * `stamp` is what the device itself says about that install (Android's last update time): the build counts as still there only while the device says the same.
 * `kept`: the install went over an app the person did not allow erasing, so what is there still holds their data.
 * @param {string} root @param {string} device @param {string} appId @param {string} environment @param {string} [sha256] @param {{ user?: string | number, stamp?: string, kept?: boolean }} [install] @returns {Promise<string | undefined>}
 */
export function swapInstalledApp(root, device, appId, environment, sha256, { user, stamp, kept } = {}) {
  const key = keyOf(device, appId, user);
  return update(root, known => {
    const previous = known[key]?.environment;
    known[key] = { environment, at: Date.now(), ...(sha256 ? { sha256 } : {}), ...(stamp ? { stamp } : {}), ...(kept ? { kept } : {}) };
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

/** Whether what is on the device is an install the Runner made for itself, untouched since: replacing it erases nothing of the person's, even when the project builds without the development mark. @param {string} root @param {string} device @param {string} appId @param {string | number | undefined} user @param {string | undefined} stamp what the device says now */
export async function ownInstall(root, device, appId, user, stamp) {
  const known = (await readKnown(root))[keyOf(device, appId, user)];
  return Boolean(stamp) && known?.stamp === stamp && !known?.kept;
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
