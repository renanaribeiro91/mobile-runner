// @ts-check
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { exec } from '../../../../shared/process/execution/child/child.mjs';
import { androidSdkPath } from '../../../toolchain/infrastructure/android/android-sdk.mjs';
import { findAndroidStudio, studioInfo, studioIsReplaceable } from '../../../toolchain/infrastructure/android/android-studio.mjs';
import { probeXcode } from '../../../toolchain/infrastructure/apple/xcode.mjs';
import { stableRevision } from '../../../toolchain/infrastructure/install/android/command-line-tools.mjs';
import { ANDROID_MANIFEST, ANDROID_REPOSITORY } from '../../../toolchain/infrastructure/install/android/install-android-sdk.constants.mjs';
import { fetchText, requestContext } from '../../../toolchain/infrastructure/install/common/archive/download.mjs';
import { isNewer } from '../../../../shared/domain/values/order/version-order.mjs';
import { studioVersion } from '../../domain/tool-versions.mjs';
import { FRESH_MS, LOOKUP_MS, STUDIO_FEED, XCODE_LISTING } from './tool-updates.constants.mjs';

/** `id` is the line of Ajustes it belongs to; `installId` is what brings the new version, absent when it cannot be done from here (`note` says why). @typedef {{ id: string, current: string, latest: string, installId?: string, note?: string }} ToolUpdate */

const download = async (/** @type {string} */ url) => fetchText(url, { ...await requestContext({}), signal: AbortSignal.timeout(LOOKUP_MS) });
const macVersion = () => exec('/usr/bin/sw_vers', ['-productVersion'], { timeout: 5000 }).then((/** @type {{ stdout: string }} */ { stdout }) => stdout.trim());

/** @param {{ fetch: typeof download, find?: typeof findAndroidStudio, platform?: NodeJS.Platform }} deps @returns {Promise<ToolUpdate[]>} */
export async function studioUpdate({ fetch, find = findAndroidStudio, platform = process.platform }) {
  const place = await find({ platform });
  const build = place && (await studioInfo(place, platform))?.buildNumber;
  if (!place || !build) return [];
  const release = /<channel [^>]*status="release"[^>]*>[\s\S]*?<build [^>]*?number="AI-([\d.]+)"[^>]*?version="([^"]+)"/.exec(await fetch(STUDIO_FEED));
  if (!release || !isNewer(release[1], build)) return [];
  return [{ id: 'android-studio', current: studioVersion(build) ?? build, latest: release[2].split('|').at(-1)?.trim() ?? release[2],
    ...(studioIsReplaceable(place, { platform }) ? { installId: 'android-studio-update' } : { note: 'Atualize pelo programa que o instalou neste computador.' }) }];
}

/** @param {{ fetch: typeof download, probe?: typeof probeXcode, macos?: () => Promise<string>, platform?: NodeJS.Platform }} deps @returns {Promise<ToolUpdate[]>} */
export async function xcodeUpdate({ fetch, probe = probeXcode, macos = macVersion, platform = process.platform }) {
  if (platform !== 'darwin') return [];
  const found = await probe();
  if (!found.ok) return [];
  const { version, minimumOsVersion } = JSON.parse(await fetch(XCODE_LISTING)).results[0];
  if (!isNewer(version, found.version)) return [];
  return [{ id: 'xcode', current: found.version, latest: version, ...(minimumOsVersion && isNewer(minimumOsVersion, await macos()) ? { note: `Precisa do macOS ${minimumOsVersion} ou mais novo.` } : { installId: 'xcode-update' }) }];
}

/** @param {{ fetch: typeof download, sdk?: string }} deps @returns {Promise<ToolUpdate[]>} */
export async function androidSdkUpdates({ fetch, sdk = androidSdkPath() }) {
  const installed = await Promise.all([['adb', 'platform-tools', 'android-sdk-update'], ['emulator', 'emulator', 'android-emulator-update']].map(async ([id, folder, installId]) =>
    ({ id, folder, installId, current: /^Pkg\.Revision=([\d.]+)/m.exec(await readFile(path.join(sdk, folder, 'source.properties'), 'utf8').catch(() => ''))?.[1] })));
  if (!installed.some(item => item.current)) return [];
  const manifest = await fetch(new URL(ANDROID_MANIFEST, ANDROID_REPOSITORY).href);
  return installed.flatMap(({ id, folder, installId, current }) => {
    const latest = current && stableRevision(manifest, folder);
    return latest && isNewer(latest, current) ? [{ id, current, latest, installId }] : [];
  });
}

/**
 * The new versions of what this computer already has. What is installed is read each time, so a tool just updated, here or outside, is never offered again; only what the makers publish is kept.
 * A source out of reach answers with what it last said, and without that only leaves its own tool without news.
 */
export function createToolUpdates({ fetch = download, sources = [studioUpdate, xcodeUpdate, androidSdkUpdates], now = Date.now } = {}) {
  /** @type {Map<string, { at: number, text: Promise<string> }>} */
  const pages = new Map();
  const read = (/** @type {string} */ url, /** @type {boolean} */ fresh) => {
    const kept = pages.get(url);
    if (kept && !fresh && now() - kept.at < FRESH_MS) return kept.text;
    const text = Promise.resolve(fetch(url)).catch(error => {
      if (kept) { pages.set(url, kept); return kept.text; }
      pages.delete(url);
      throw error;
    });
    pages.set(url, { at: now(), text });
    return text;
  };
  return {
    /** @param {{ fresh?: boolean }} [options] */
    list: async ({ fresh = false } = {}) => (await Promise.all(sources.map(source => source({ fetch: url => read(url, fresh) }).catch(() => /** @type {ToolUpdate[]} */ ([]))))).flat(),
  };
}
