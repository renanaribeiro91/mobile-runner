// @ts-check
import { access, copyFile, lstat, mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inside } from '../security/paths.mjs';

const MAX_BYTES = 1024 * 1024;
/** The machine-local files a native build reads and a project keeps out of Git on purpose. */
const LOCAL_NAMES = /^(?:local\.properties|keystore\.properties|key\.properties|google-services\.json|GoogleService-Info\.plist|[^/]+\.(?:jks|keystore))$/;
/** Where they live: the Android project, its app module and the module's flavor folders, and the iOS app folder. */
const FOLDERS = ['android', 'android/app', 'ios/App', 'ios/App/App'];

const exists = (/** @type {string} */ file) => access(file).then(() => true, () => false);

/** @param {string} root @returns {Promise<string[]>} */
async function candidates(root) {
  const flavors = (await readdir(path.join(root, 'android/app/src'), { withFileTypes: true }).catch(() => [])).filter(entry => entry.isDirectory()).map(entry => `android/app/src/${entry.name}`);
  const found = [];
  for (const folder of [...FOLDERS, ...flavors]) {
    for (const entry of await readdir(path.join(root, folder), { withFileTypes: true }).catch(() => [])) {
      if (entry.isFile() && LOCAL_NAMES.test(entry.name)) found.push(`${folder}/${entry.name}`);
    }
  }
  return found;
}

/**
 * Brings the local-only files of the person's folder (the SDK location, Firebase configuration, signing keys) to the session workspace, where the
 * build runs, so it builds as it does in their terminal. A file the workspace already has (the committed one) stays; links and large files are not followed.
 * Returns the relative paths it placed.
 * @param {{ from: string, to: string }} folders @returns {Promise<string[]>}
 */
export async function carryLocalFiles({ from, to }) {
  const origin = await realpath(from).catch(() => null);
  if (!origin) return [];
  const placed = [];
  for (const relative of await candidates(origin)) {
    const source = path.join(origin, relative);
    const target = path.join(to, relative);
    const info = await lstat(source).catch(() => null);
    if (!info?.isFile() || info.size > MAX_BYTES || await exists(target)) continue;
    if (!inside(origin, await realpath(source).catch(() => ''))) continue;
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(source, target);
    placed.push(relative);
  }
  return placed;
}

/** `sdk.dir` of a local.properties text, unescaped as Java reads it (`\:`, `\\`); null when absent. @param {string} text */
export const sdkDirIn = text => {
  const value = /^\s*sdk\.dir\s*[=:]\s*(.*?)\s*$/m.exec(text)?.[1];
  return value ? value.replace(/\\([:=\\ ])/g, '$1') : null;
};

/**
 * The SDK folder the workspace's local.properties names. One that exists is the SDK the person builds with, and the Runner uses the same one.
 * One that does not (a file committed from another computer) is rewritten to `fallback`, so Gradle does not stop on a path that is not here.
 * @param {{ work: string, fallback: string }} options @returns {Promise<string | null>} the SDK in use from that file, or null when it names none
 */
export async function adoptSdkDir({ work, fallback }) {
  const file = path.join(work, 'android/local.properties');
  const text = await readFile(file, 'utf8').catch(() => '');
  const named = sdkDirIn(text);
  if (!named) return null;
  if (await exists(named)) return named;
  await writeFile(file, text.replace(/^\s*sdk\.dir\s*[=:].*$/m, `sdk.dir=${fallback.replace(/\\/g, '\\\\').replace(/:/g, '\\:')}`));
  return fallback;
}
