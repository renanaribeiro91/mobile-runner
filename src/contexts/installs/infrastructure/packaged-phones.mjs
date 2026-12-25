// @ts-check
import { readFile, rm } from 'node:fs/promises';
import { rename } from '../../../shared/files/raw-fs.mjs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { ownedPath, writePrivate } from '../../../shared/files/owned-paths.mjs';
import { FILE, KEEP } from './packaged-phones.constants.mjs';

let queue = Promise.resolve();

const keyOf = (/** @type {string} */ repositoryId, /** @type {string} */ device) => `${repositoryId}|${device}`;
const readKnown = async root => /** @type {Record<string, number>} */ (await readFile(path.join(root, FILE), 'utf8').then(text => JSON.parse(text), () => ({})));

/** The phones (per project) where the app needs a secure address and so runs packaged: Runner state, never the app's or the contract's. */
function update(root, change) {
  const done = queue.then(async () => {
    const known = await readKnown(root);
    change(known);
    const kept = Object.fromEntries(Object.entries(known).sort((a, b) => b[1] - a[1]).slice(0, KEEP));
    const temp = await writePrivate(root, `packaged-phones-${randomUUID()}.tmp`, JSON.stringify(kept));
    await rename(temp, await ownedPath(root, FILE)).catch(async error => { await rm(temp, { force: true }); throw error; });
  });
  queue = done.then(() => {}, () => {});
  return done;
}

/** @param {string} root @param {string} repositoryId @param {string} device */
export const rememberPackagedPhone = (root, repositoryId, device) => update(root, known => { known[keyOf(repositoryId, device)] = Date.now(); });

/** @param {string} root @param {string} repositoryId @param {string} device */
export const forgetPackagedPhone = (root, repositoryId, device) => update(root, known => { delete known[keyOf(repositoryId, device)]; });

/** @param {string} root @param {string} repositoryId @param {string} device */
export async function isPackagedPhone(root, repositoryId, device) {
  return keyOf(repositoryId, device) in await readKnown(root);
}
