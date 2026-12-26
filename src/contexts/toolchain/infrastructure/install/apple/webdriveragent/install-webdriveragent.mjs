import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { managedWdaDir } from '../../../environment/tools/toolchains.mjs';
import { done, installArchive } from '../../common/archive/install-archive.mjs';
import { swapInFolder } from '../../common/archive/owned-folder.mjs';
import { WDA_VERSION, WDA_SHA512, WDA_TARBALL } from './install-webdriveragent.constants.mjs';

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
