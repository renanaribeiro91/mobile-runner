import { existsSync } from 'node:fs';
import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { hostAvdArchitecture } from '../../android/android-sdk.mjs';
import { findSdkManager } from '../../android/sdkmanager.mjs';
import { toolchainRoot } from '../../environment/tools/toolchains.mjs';
import { fetchText, requestContext } from '../common/archive/download.mjs';
import { installArchive } from '../common/archive/install-archive.mjs';
import { ownedRoot, swapInFolder } from '../common/archive/owned-folder.mjs';
import { ANDROID_REPOSITORY, ANDROID_MANIFEST } from './install-android-sdk.constants.mjs';
import { sdkTool } from './sdk-tool.mjs';

/** The archive of `packagePath` for this host (stable channel first); packages without host fields serve every host. */
function androidArchive(manifest, { platform, arch }, packagePath = 'cmdline-tools;latest') {
  const host = { darwin: 'macosx', linux: 'linux', win32: 'windows' }[platform], hostArch = { x64: 'x64', arm64: 'aarch64' }[arch];
  const blocks = [...manifest.matchAll(new RegExp(`<remotePackage path="${packagePath.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}">([\\s\\S]*?)</remotePackage>`, 'g'))].map(match => match[1]);
  const block = blocks.find(item => /<channelRef ref="channel-0"\/>/.test(item)) ?? blocks[0] ?? '';
  for (const [, archive] of block.matchAll(/<archive>([\s\S]*?)<\/archive>/g)) {
    const field = tag => new RegExp(`<${tag}(?: [^>]*)?>([^<]+)</${tag}>`).exec(archive)?.[1];
    if ((!field('host-os') || field('host-os') === host) && (!field('host-arch') || field('host-arch') === hostArch)) return { file: field('url'), sha1: field('checksum'), size: Number(field('size')) };
  }
  return null;
}

/** The version of `packagePath` in the stable channel of the repository, or null. @param {string} manifest @param {string} packagePath */
export function stableRevision(manifest, packagePath) {
  const block = [...manifest.matchAll(new RegExp(`<remotePackage path="${packagePath}">([\\s\\S]*?)</remotePackage>`, 'g'))].map(match => match[1]).find(item => /<channelRef ref="channel-0"\/>/.test(item)) ?? '';
  const revision = /<revision>([\s\S]*?)<\/revision>/.exec(block)?.[1] ?? '';
  return ['major', 'minor', 'micro'].flatMap(part => new RegExp(`<${part}>(\\d+)</${part}>`).exec(revision)?.[1] ?? []).join('.') || null;
}

/** Bytes one sdkmanager step will download (packages already installed are skipped by it), from the repository's own sizes; undefined (never a guess) when any is missing. */
export async function downloadTotal(packages, options, sdk) {
  const repository = options.repositoryUrl ?? ANDROID_REPOSITORY, host = { platform: options.platform ?? process.platform, arch: options.arch ?? await hostAvdArchitecture() };
  const manifests = new Map();
  try {
    const requestOptions = await requestContext(options);
    let total = 0;
    for (const name of packages) {
      if (existsSync(path.join(sdk, name.replaceAll(';', '/'), 'package.xml'))) continue;
      const manifest = name.startsWith('system-images;') ? `sys-img/${name.split(';')[2]}/sys-img2-3.xml` : options.manifestName ?? ANDROID_MANIFEST;
      if (!manifests.has(manifest)) manifests.set(manifest, await fetchText(new URL(manifest, repository).href, requestOptions));
      const size = androidArchive(manifests.get(manifest), host, name)?.size;
      if (!(size > 0)) return undefined;
      total += size;
    }
    return total || undefined;
  } catch (error) { if (options.signal?.aborted) throw error; return undefined; }
}

/**
 * Puts the Command-line Tools in `cmdline-tools/latest` of the SDK, and nothing else of it: the platforms, build-tools and licenses stay as the person has them.
 * Returns the sdkmanager it placed.
 */
export async function installCommandLineTools({ sdk, root = toolchainRoot, ...options }) {
  const requestOptions = await requestContext(options);
  const repository = options.repositoryUrl ?? ANDROID_REPOSITORY;
  const archive = androidArchive(await fetchText(new URL(options.manifestName ?? ANDROID_MANIFEST, repository).href, requestOptions), { platform: options.platform ?? process.platform, arch: options.arch ?? await hostAvdArchitecture() });
  requireCondition(archive && /^[\w.-]+\.zip$/.test(archive.file ?? '') && /^[a-f0-9]{40}$/.test(archive.sha1 ?? ''), 'PLATFORM_UNSUPPORTED');
  await installArchive({ url: new URL(archive.file, repository).href, expectedHex: archive.sha1, algorithm: 'sha1', root, entry: 'cmdline-tools', lock: 'android-sdk', options,
    async place(extracted) {
      await ownedRoot(path.join(sdk, 'cmdline-tools'), sdk);
      await swapInFolder(extracted, path.join(sdk, 'cmdline-tools/latest'));
    } });
  return sdkTool(sdk, 'sdkmanager', options.platform);
}

/** The sdkmanager to use on this SDK: one it already has (the old `tools/bin` one only runs on an old Java, so a current one is installed beside it), or the Command-line Tools installed now. */
export async function sdkManagerFor(sdk, options = {}) {
  const found = await findSdkManager(sdk, options.platform);
  if (found && !found.legacy) return found.file;
  try { return await installCommandLineTools({ sdk, ...options }); }
  catch (error) { if (found) return found.file; throw error; }
}
