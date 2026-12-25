import { randomUUID } from 'node:crypto';
import { access, constants, lstat, mkdir, rm, rmdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { exec } from '../../../../../shared/process/execution/child.mjs';
import { hostAvdArchitecture } from '../../android/android-sdk.mjs';
import { androidStudioPlaces, findAndroidStudio } from '../../android/android-studio.mjs';
import { forgetJdkChoices } from '../../java/jdk.mjs';
import { toolchainRoot } from '../../environment/toolchains.mjs';
import { done, fetchText, installArchive, requestContext, swapInFolder, withDownload } from '../common/install-archive.mjs';
import { installSystemPackage } from '../common/install-system-package.mjs';

const PAGE = 'https://developer.android.com/studio?hl=en';
const MAX_DOWNLOAD_BYTES = 4 * 1024 ** 3, MAX_EXTRACTED_BYTES = 12 * 1024 ** 3;
/** A download this long outlives a few minutes without network. */
const DOWNLOAD_ATTEMPTS = 30;
const COPY_TIMEOUT_MS = 15 * 60 * 1000;

/** The stable release Google publishes on its own page: the file of this system and the checksum printed beside it. */
export function studioDownload(page, { platform, arch }) {
  const file = platform === 'darwin' ? (arch === 'arm64' ? 'mac_arm\\.dmg' : 'mac\\.dmg') : platform === 'linux' && arch === 'x64' ? 'linux\\.tar\\.gz' : null;
  requireCondition(file, 'PLATFORM_UNSUPPORTED');
  const row = new RegExp(`>\\s*(android-studio-[\\w.-]+-${file})\\s*</button>(?:(?!</tr>)[\\s\\S])*?<td>\\s*([a-f0-9]{64})\\s*</td>`).exec(page);
  const url = row && [...page.matchAll(/href="(https:\/\/(?:[\w-]+\.)*(?:gvt1\.com|google\.com)\/[^"]+)"/g)].map(match => match[1]).find(link => link.endsWith(`/${row[1]}`));
  requireCondition(url, 'TOOLCHAIN_INSTALL_FAILED');
  return { url, expectedHex: row[2] };
}

/** /Applications is the administrators' to write; who is not one keeps it in their own Applications folder. */
async function macDestination(places) {
  const writable = await access(path.dirname(places[0]), constants.W_OK).then(() => true, () => false);
  const destination = places[writable ? 0 : 1];
  await mkdir(path.dirname(destination), { recursive: true });
  return destination;
}

async function placeFromDmg(image, destination, { root, run, signal }) {
  const mount = path.join(root, `mount-${randomUUID()}`), copy = path.join(root, `studio-${randomUUID()}.app`);
  await mkdir(mount);
  try {
    await run('/usr/bin/hdiutil', ['attach', '-nobrowse', '-noautoopen', '-readonly', '-mountpoint', mount, image], { timeout: COPY_TIMEOUT_MS, signal });
    try { await run('/usr/bin/ditto', [path.join(mount, 'Android Studio.app'), copy], { timeout: COPY_TIMEOUT_MS, signal }); }
    finally { await run('/usr/bin/hdiutil', ['detach', '-force', mount], { timeout: 60000 }).catch(() => {}); }
    await swapInFolder(copy, destination);
  } finally {
    await rm(copy, { recursive: true, force: true });
    await rmdir(mount).catch(() => {});
  }
}

/** Without a menu entry the person would not find what was installed. */
async function linuxMenuEntry(destination, home) {
  const folder = path.join(home, '.local/share/applications');
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, 'android-studio.desktop'), `[Desktop Entry]\nType=Application\nName=Android Studio\nExec="${path.join(destination, 'bin/studio')}" %f\nIcon=${path.join(destination, 'bin/studio.svg')}\nCategories=Development;IDE;\nTerminal=false\nStartupWMClass=jetbrains-studio\n`);
}

/** Installs Android Studio the way each system expects: winget on Windows, Google's own file, checked, on the Mac and on Linux. One that is already here is never touched. */
export async function installAndroidStudio(options = {}) {
  const platform = options.platform ?? process.platform, home = options.home ?? os.homedir(), places = options.places ?? androidStudioPlaces({ platform, home });
  const result = { id: 'android-studio' };
  if (await findAndroidStudio({ platform, places })) { done(options); return result; }
  if (platform === 'win32') await (options.system ?? installSystemPackage)('android-studio', options);
  else {
    const root = options.root ?? toolchainRoot;
    const { url, expectedHex } = studioDownload(await fetchText(options.pageUrl ?? PAGE, await requestContext(options)), { platform, arch: options.arch ?? await hostAvdArchitecture({ platform }) });
    const download = { url, expectedHex, root, options, maxBytes: MAX_DOWNLOAD_BYTES, attempts: DOWNLOAD_ATTEMPTS };
    if (platform === 'darwin') {
      const destination = await macDestination(places);
      await withDownload({ ...download, suffix: '.dmg' }, async image => {
        try { options.onProgress?.({ step: 'extract' }); } catch {}
        await placeFromDmg(image, destination, { root, run: options.run ?? exec, signal: options.signal });
      });
    } else {
      const destination = places[0];
      // A folder of the person's with this name and no Android Studio in it is theirs: it is not replaced.
      requireCondition(!await lstat(destination).then(() => true, () => false), 'TOOLCHAIN_INSTALL_FAILED');
      await installArchive({ ...download, entry: 'android-studio', lock: 'android-studio', maxExtractedBytes: MAX_EXTRACTED_BYTES, extractTimeoutMs: COPY_TIMEOUT_MS, place: extracted => swapInFolder(extracted, destination) });
      await linuxMenuEntry(destination, home);
    }
  }
  forgetJdkChoices();
  done(options);
  return result;
}
