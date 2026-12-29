import { randomUUID } from 'node:crypto';
import { access, constants, lstat, mkdir, rm, rmdir, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { exec } from '../../../../../shared/process/execution/child/child.mjs';
import { hostAvdArchitecture } from '../../android/android-sdk.mjs';
import { androidStudioPlaces, findAndroidStudio, studioIsReplaceable } from '../../android/android-studio.mjs';
import { forgetJdkChoices } from '../../java/jdk.mjs';
import { toolchainRoot } from '../../environment/tools/toolchains.mjs';
import { done, installArchive } from '../common/archive/install-archive.mjs';
import { fetchText, requestContext, withDownload } from '../common/archive/download.mjs';
import { swapInFolder } from '../common/archive/owned-folder.mjs';
import { installSystemPackage } from '../common/package/install-system-package.mjs';
import { PAGE, MAX_DOWNLOAD_BYTES, MAX_EXTRACTED_BYTES, DOWNLOAD_ATTEMPTS, COPY_TIMEOUT_MS } from './install-android-studio.constants.mjs';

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

/** Replacing a program that is open would take it from under the work in it. Windows has its own installer, which handles that. */
async function assertStudioClosed(place, { platform, run }) {
  if (platform === 'win32') return;
  const { stdout } = await run('/bin/ps', ['-Ao', 'command='], { timeout: 15000, maxBuffer: 16 * 1024 * 1024 });
  requireCondition(!stdout.split('\n').some(line => line.startsWith(`${place}/`)), 'TOOL_IS_OPEN');
}

/** Without a menu entry the person would not find what was installed. */
async function linuxMenuEntry(destination, home) {
  const folder = path.join(home, '.local/share/applications');
  await mkdir(folder, { recursive: true });
  await writeFile(path.join(folder, 'android-studio.desktop'), `[Desktop Entry]\nType=Application\nName=Android Studio\nExec="${path.join(destination, 'bin/studio')}" %f\nIcon=${path.join(destination, 'bin/studio.svg')}\nCategories=Development;IDE;\nTerminal=false\nStartupWMClass=jetbrains-studio\n`);
}

/** Installs Android Studio the way each system expects: winget on Windows, Google's own file, checked, on the Mac and on Linux. One that is already here is only replaced with `update`, where it is, and never while it is open. */
export async function installAndroidStudio(options = {}) {
  const platform = options.platform ?? process.platform, home = options.home ?? os.homedir(), places = options.places ?? androidStudioPlaces({ platform, home });
  const result = { id: 'android-studio' };
  const here = await findAndroidStudio({ platform, places });
  if (here && !options.update) { done(options); return result; }
  if (here) {
    requireCondition(studioIsReplaceable(here, { platform, places }), 'TOOLCHAIN_UNSUPPORTED');
    await assertStudioClosed(here, { platform, run: options.run ?? exec });
  }
  if (platform === 'win32') await (options.system ?? installSystemPackage)('android-studio', options);
  else {
    const root = options.root ?? toolchainRoot;
    const { url, expectedHex } = studioDownload(await fetchText(options.pageUrl ?? PAGE, await requestContext(options)), { platform, arch: options.arch ?? await hostAvdArchitecture({ platform }) });
    const download = { url, expectedHex, root, options, maxBytes: MAX_DOWNLOAD_BYTES, attempts: DOWNLOAD_ATTEMPTS };
    if (platform === 'darwin') {
      const destination = here ?? await macDestination(places);
      await withDownload({ ...download, suffix: '.dmg' }, async image => {
        try { options.onProgress?.({ step: 'extract' }); } catch {}
        // The download takes minutes: it may have been opened meanwhile.
        if (here) await assertStudioClosed(here, { platform, run: options.run ?? exec });
        await placeFromDmg(image, destination, { root, run: options.run ?? exec, signal: options.signal });
      });
    } else {
      const destination = places[0];
      // A folder of the person's with this name and no Android Studio in it is theirs: it is not replaced.
      requireCondition(here === destination || !await lstat(destination).then(() => true, () => false), 'TOOLCHAIN_INSTALL_FAILED');
      await installArchive({ ...download, entry: 'android-studio', lock: 'android-studio', maxExtractedBytes: MAX_EXTRACTED_BYTES, extractTimeoutMs: COPY_TIMEOUT_MS, place: extracted => swapInFolder(extracted, destination) });
      await linuxMenuEntry(destination, home);
    }
  }
  forgetJdkChoices();
  done(options);
  return result;
}
