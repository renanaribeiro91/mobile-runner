// @ts-check
import { access, readdir } from 'node:fs/promises';
import path from 'node:path';

/** @param {string} version */
const numbers = version => version.split('.').map(Number);
/** Higher version first: "19.0" before "16.0" before "9.0". @param {string} a @param {string} b */
const newest = (a, b) => { const [x, y] = [numbers(a), numbers(b)]; for (let index = 0; index < Math.max(x.length, y.length); index++) if ((x[index] ?? 0) !== (y[index] ?? 0)) return (y[index] ?? 0) - (x[index] ?? 0); return 0; };

/**
 * The sdkmanager an SDK has, whichever way it was installed: `cmdline-tools/latest`, then the highest `cmdline-tools/<version>` (Android Studio keeps the
 * numbered folder, and `latest-2` style names after it), then the old `tools/bin`, which `legacy` marks because it only runs on an old Java. Null when there is none.
 * @param {string} sdk @param {string} [platform] @returns {Promise<{ file: string, legacy: boolean } | null>}
 */
export async function findSdkManager(sdk, platform = process.platform) {
  const name = platform === 'win32' ? 'sdkmanager.bat' : 'sdkmanager';
  const root = path.join(sdk, 'cmdline-tools');
  const folders = await readdir(root).catch(() => /** @type {string[]} */ ([]));
  const numbered = folders.filter(folder => /^\d+(\.\d+)*$/.test(folder)).sort(newest);
  const renamed = folders.filter(folder => /^latest-\d+$/.test(folder)).sort();
  const candidates = [...['latest', ...numbered, ...renamed].map(folder => ({ dir: path.join(root, folder), legacy: false })), { dir: path.join(sdk, 'tools'), legacy: true }];
  for (const { dir, legacy } of candidates) {
    const file = path.join(dir, 'bin', name);
    if (await access(file).then(() => true, () => false)) return { file, legacy };
  }
  return null;
}
