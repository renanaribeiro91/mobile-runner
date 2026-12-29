import { access, readFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { APP } from './android-studio.constants.mjs';

/** Where Android Studio is put on each system by its own installer, the package managers and the Runner; the first is where the Runner puts it. */
export function androidStudioPlaces({ platform = process.platform, env = process.env, home = os.homedir() } = {}) {
  if (platform === 'darwin') return ['/Applications', path.join(home, 'Applications')].map(folder => path.join(folder, APP));
  if (platform === 'win32') return [env.ProgramFiles ?? 'C:\\Program Files', env['ProgramFiles(x86)'], path.join(env.LOCALAPPDATA ?? path.join(home, 'AppData', 'Local'), 'Programs')].filter(Boolean)
    .flatMap(base => [path.join(base, 'Android', 'Android Studio'), path.join(base, 'Android Studio')]);
  return [path.join(home, 'android-studio'), '/opt/android-studio', '/usr/local/android-studio', '/snap/android-studio/current', path.join(home, '.local/share/JetBrains/Toolbox/apps/android-studio'), '/var/lib/flatpak/app/com.google.AndroidStudio/current/active/files/extra/android-studio'];
}

/** The Java that comes inside an Android Studio. */
export const studioJava = (/** @type {string} */ place, platform = process.platform) => path.join(place, platform === 'darwin' ? 'Contents/jbr' : 'jbr');

/** What has to be in the folder for it to be an Android Studio: a leftover empty folder is not one. */
const proof = (/** @type {string} */ place, /** @type {string} */ platform) => path.join(place, ...({ darwin: ['Contents', 'Info.plist'], win32: ['bin', 'studio64.exe'] }[platform] ?? ['product-info.json']));

/** What the Android Studio in `place` says of itself, or null. @returns {Promise<{ buildNumber?: string } | null>} */
export const studioInfo = (/** @type {string} */ place, platform = process.platform) => readFile(path.join(place, ...(platform === 'darwin' ? ['Contents', 'Resources'] : []), 'product-info.json'), 'utf8').then(JSON.parse).catch(() => null);

/** Whether the Runner can put a new one in its place: on Linux only the folder it installs to, the others belong to a package manager. */
export const studioIsReplaceable = (/** @type {string} */ place, { platform = process.platform, places = androidStudioPlaces({ platform }) } = {}) => platform !== 'linux' || place === places[0];

/** The folder of the Android Studio of this computer, or null: only files are read, nothing is opened. */
export async function findAndroidStudio({ platform = process.platform, places = androidStudioPlaces({ platform }) } = {}) {
  const found = await Promise.all(places.map(place => access(proof(place, platform)).then(() => place, () => null)));
  return found.find(Boolean) ?? null;
}
