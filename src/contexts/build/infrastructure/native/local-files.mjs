// @ts-check
import { access, copyFile, cp, lstat, mkdir, readdir, readFile, realpath, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { inside } from '../../../../shared/files/owned-paths.mjs';

const MAX_BYTES = 1024 * 1024;
/** The machine-local files a native build reads and a project keeps out of Git on purpose. */
const LOCAL_NAMES = /^(?:local\.properties|keystore\.properties|key\.properties|google-services\.json|GoogleService-Info\.plist|[^/]+\.(?:jks|keystore))$/;
/** Where they live: the Android project, its app module and the module's flavor folders, and the iOS app folder. */
const FOLDERS = ['android', 'android/app', 'ios/App', 'ios/App/App'];

const exists = (/** @type {string} */ file) => access(file).then(() => true, () => false);
/** The properties files that name another file (the signing key) by a path the build resolves from its own folder. */
const KEY_PROPERTIES = /^(?:keystore|key)\.properties$/;
/** Gradle resolves `storeFile` from the app module (`file(...)`) or from the Android project (`rootProject.file(...)`): both are tried. */
const STORE_BASES = ['android/app', 'android'];

/** The relative `storeFile` a signing properties text names, or null (absolute paths already exist on this computer; ones that climb out are not followed). @param {string} text */
const storeFileIn = text => {
  const value = /^\s*storeFile\s*[=:]\s*(.*?)\s*$/m.exec(text)?.[1]?.replace(/\\([:=\\ ])/g, '$1');
  return value && !path.isAbsolute(value) && !/^[A-Za-z]:/.test(value) && !path.normalize(value).startsWith('..') ? path.normalize(value) : null;
};

/** @param {string} root @param {string} [platform] @returns {Promise<string[]>} */
async function candidates(root, platform) {
  const flavors = (await readdir(path.join(root, 'android/app/src'), { withFileTypes: true }).catch(() => [])).filter(entry => entry.isDirectory()).map(entry => `android/app/src/${entry.name}`);
  const found = [];
  for (const folder of [...FOLDERS, ...flavors].filter(item => !platform || item.startsWith(`${platform}/`) || item === platform)) {
    for (const entry of await readdir(path.join(root, folder), { withFileTypes: true }).catch(() => [])) {
      if (entry.isFile() && LOCAL_NAMES.test(entry.name)) found.push(`${folder}/${entry.name}`);
    }
  }
  return found;
}

/**
 * Brings the local-only files of the person's folder (the SDK location, Firebase configuration, signing keys) to the session workspace, where the
 * build runs, so it builds as it does in their terminal. A file the workspace already has (the committed one) stays; links and large files are not followed.
 * Only the session's platform folder is carried (`android` or `ios`); with none named, both. Returns the relative paths it placed.
 * A signing properties file that names its key by a relative `storeFile` brings that file too; a file over the size limit is skipped and reported to `onSkip`.
 * @param {{ from: string, to: string, platform?: string, onSkip?: (relative: string, bytes: number) => void }} folders @returns {Promise<string[]>}
 */
export async function carryLocalFiles({ from, to, platform, onSkip }) {
  const origin = await realpath(from).catch(() => null);
  if (!origin) return [];
  const placed = [];
  /** @param {string} relative */
  const carry = async relative => {
    const source = path.join(origin, relative);
    const target = path.join(to, relative);
    const info = await lstat(source).catch(() => null);
    if (!info?.isFile() || await exists(target)) return;
    if (!inside(origin, await realpath(source).catch(() => ''))) return;
    if (info.size > MAX_BYTES) { onSkip?.(relative, info.size); return; }
    await mkdir(path.dirname(target), { recursive: true });
    await copyFile(source, target);
    placed.push(relative);
  };
  for (const relative of await candidates(origin, platform)) {
    await carry(relative);
    if (!KEY_PROPERTIES.test(path.basename(relative))) continue;
    const named = storeFileIn(await readFile(path.join(origin, relative), 'utf8').catch(() => ''));
    if (named) for (const base of new Set([path.dirname(relative), ...STORE_BASES])) await carry(path.posix.join(base, named.split(path.sep).join('/')));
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

/** What a native project folder holds that is rebuilt or fetched again, never carried: dependencies, build output and caches. */
const REGENERATED = new Set(['Pods', 'build', 'DerivedData', '.runner-derived', '.gradle', '.idea', 'xcuserdata', 'node_modules']);

/**
 * A native project the repository keeps out of Git (`ios` or `android`, often with only a few files committed) and the person has in their own folder is the one
 * their IDE builds, so the session starts from it: what the version does not have is copied to the workspace before the project's own steps, which run on top of it
 * as in their terminal. A file the version has stays. Regenerated folders, links and files over the size limit are not carried; the person's folder is only read.
 * Returns how many files it carried.
 * @param {{ from: string, to: string, platform: string, onSkip?: (relative: string, bytes: number) => void }} folders
 */
export async function carryNativeProject({ from, to, platform, onSkip }) {
  if (platform !== 'ios' && platform !== 'android') return 0;
  const origin = await realpath(from).catch(() => null);
  const source = origin && path.join(origin, platform);
  if (!source || !(await lstat(source).catch(() => null))?.isDirectory()) return 0;
  let carried = 0;
  await cp(source, path.join(to, platform), { recursive: true, force: false, errorOnExist: false, verbatimSymlinks: true, filter: async file => {
    const info = await lstat(file).catch(() => null);
    if (!info || info.isSymbolicLink() || REGENERATED.has(path.basename(file))) return false;
    if (!info.isFile()) return true;
    if (await exists(path.join(to, path.relative(origin, file)))) return false;
    if (info.size > MAX_BYTES) { onSkip?.(path.relative(origin, file), info.size); return false; }
    carried++;
    return true;
  } });
  return carried;
}
