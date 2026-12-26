import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, chmod, cp, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { rename } from '../../../../../../shared/files/content/raw-fs.mjs';
import { managedXcbeautifyDir, toolchainRoot } from '../../../environment/tools/toolchains.mjs';
import { installArchive } from '../../common/archive/install-archive.mjs';
import { ownedRoot } from '../../common/archive/owned-folder.mjs';
import { XCBEAUTIFY_VERSION, XCBEAUTIFY_SHA256, XCBEAUTIFY_URL } from './install-xcbeautify.constants.mjs';

/** The formatter for the iPhone build log: the pinned release, in the Runner's toolchains, no Homebrew. Resolves to its path, or null when it is not available (not a Mac, no network): the log is then shown as xcodebuild prints it. */
export async function installXcbeautify({ dir = managedXcbeautifyDir, root = toolchainRoot, ...options } = {}) {
  if ((options.platform ?? process.platform) !== 'darwin') return null;
  const binary = path.join(dir, `${XCBEAUTIFY_VERSION}/xcbeautify`);
  if (await access(binary, constants.X_OK).then(() => true, () => false)) return binary;
  try {
    await installArchive({ url: options.url ?? XCBEAUTIFY_URL, expectedHex: options.sha256 ?? XCBEAUTIFY_SHA256, root, entry: 'release/xcbeautify', lock: 'xcbeautify', options: { retryDelayMs: 200, ...options },
      async place(extracted) {
        await ownedRoot(dir, root);
        await mkdir(path.dirname(binary), { recursive: true, mode: 0o700 });
        const staged = `${binary}.new-${randomUUID()}`;
        await cp(extracted, staged);
        await chmod(staged, 0o755);
        await rename(staged, binary);
      } });
    return binary;
  } catch { return null; }
}
