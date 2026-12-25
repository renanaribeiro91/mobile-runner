import { randomUUID } from 'node:crypto';
import { constants } from 'node:fs';
import { access, chmod, cp, mkdir } from 'node:fs/promises';
import path from 'node:path';
import { rename } from '../../../../../shared/files/raw-fs.mjs';
import { managedXcbeautifyDir, toolchainRoot } from '../../environment/toolchains.mjs';
import { installArchive, ownedRoot } from '../common/install-archive.mjs';

/** xcbeautify (MIT, github.com/cpisciotta/xcbeautify) 3.2.1, checked 2026-12-15: the universal macOS zip's sha256 matches the one GitHub publishes for the release. */
const XCBEAUTIFY_VERSION = '3.2.1';

const XCBEAUTIFY_SHA256 = '87fdbe786f71d7b2ee28c5c1ca97087587292f2c5c6f9e721cf02db8b2a3c241';
const XCBEAUTIFY_URL = `https://github.com/cpisciotta/xcbeautify/releases/download/${XCBEAUTIFY_VERSION}/xcbeautify-${XCBEAUTIFY_VERSION}-universal-apple-macosx.zip`;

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
