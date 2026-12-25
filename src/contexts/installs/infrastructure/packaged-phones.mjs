// @ts-check
import { FILE, KEEP } from './packaged-phones.constants.mjs';
import { createRecentRecord } from './recent-record.mjs';

const keyOf = (/** @type {string} */ repositoryId, /** @type {string} */ device) => `${repositoryId}|${device}`;

/** The phones (per project) where the app needs a secure address and so runs packaged: Runner state, never the app's or the contract's. */
/** @type {ReturnType<typeof createRecentRecord<number>>} */
const { read: readKnown, update } = createRecentRecord({ file: FILE, keep: KEEP, at: used => used });

/** @param {string} root @param {string} repositoryId @param {string} device */
export const rememberPackagedPhone = (root, repositoryId, device) => update(root, known => { known[keyOf(repositoryId, device)] = Date.now(); });

/** @param {string} root @param {string} repositoryId @param {string} device */
export const forgetPackagedPhone = (root, repositoryId, device) => update(root, known => { delete known[keyOf(repositoryId, device)]; });

/** @param {string} root @param {string} repositoryId @param {string} device */
export async function isPackagedPhone(root, repositoryId, device) {
  return keyOf(repositoryId, device) in await readKnown(root);
}
