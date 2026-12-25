import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { managedWdaDir } from '../../environment/toolchains.mjs';
import { done, installArchive, swapInFolder } from '../common/install-archive.mjs';

/** npm `appium-webdriveragent`, checked 2026-12-02: the registry's `dist.integrity` (sha512) matches the tarball downloaded from registry.npmjs.org. */
export const WDA_VERSION = '17.2.1';

const WDA_SHA512 = 'dbe4771a90c8567cc1174e899c8607e2dc3384ad9b3504800eecdc71f633b277ee548b28fedbbe8c1b4c0e7344dedd699273538c6a4afe69df813068e6f76880';
const WDA_TARBALL = `https://registry.npmjs.org/appium-webdriveragent/-/appium-webdriveragent-${WDA_VERSION}.tgz`;

/** Where the pinned WebDriverAgent project lives once installed. */
export const wdaSourceDir = (root = managedWdaDir) => path.join(root, WDA_VERSION, 'source');

/** Downloads the pinned WebDriverAgent project (the npm package, verified by SHA-512) into dataDir; no-op when it is already there. */
export async function installWebDriverAgent(options = {}) {
  requireCondition((options.platform ?? process.platform) === 'darwin', 'TOOLCHAIN_UNSUPPORTED');
  const root = options.root ?? managedWdaDir, source = wdaSourceDir(root);
  if (existsSync(path.join(source, 'WebDriverAgent.xcodeproj'))) { done(options); return { id: 'webdriveragent', version: WDA_VERSION, source }; }
  await installArchive({ url: options.url ?? WDA_TARBALL, expectedHex: options.sha512 ?? WDA_SHA512, algorithm: 'sha512', root, entry: 'package', lock: 'webdriveragent', options,
    async place(extracted) {
      requireCondition(existsSync(path.join(extracted, 'WebDriverAgent.xcodeproj')), 'TOOLCHAIN_INSTALL_FAILED');
      // Beside the source live the builds per Xcode: only the source is replaced, and an existing one stays until the new one is in place.
      await mkdir(path.dirname(source), { recursive: true, mode: 0o700 });
      await swapInFolder(extracted, source);
    } });
  done(options);
  return { id: 'webdriveragent', version: WDA_VERSION, source };
}
