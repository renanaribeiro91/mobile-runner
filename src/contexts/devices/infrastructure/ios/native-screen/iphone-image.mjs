// @ts-check
import { access, mkdir, rm } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { rename } from '../../../../../shared/files/content/raw-fs.mjs';
import { toolchainRoot } from '../../../../toolchain/infrastructure/environment/tools/toolchains.mjs';
import { withDownload } from '../../../../toolchain/infrastructure/install/common/archive/download.mjs';
import { run } from '../../connection/command/device-command.mjs';
import { aloneOn } from '../device/devicectl/devicectl.mjs';
import { IMAGE_BUILD, IMAGE_FILES, IMAGE_URL, INSTALL_MS, MOST_BYTES, SETTLE_MS } from './iphone-image.constants.mjs';
import { keepingTunnel, openTunnel } from './iphone-tunnel.mjs';

/** @type {Promise<string> | undefined} */
let fetching;

/** Apple's developer image on this computer, downloaded once and checked. @param {{ root?: string, download?: typeof withDownload }} [deps] @returns {Promise<string>} its folder */
export function imageFolder({ root = path.join(toolchainRoot, 'iphone-image'), download = withDownload } = {}) {
  return fetching ??= (async () => {
    const folder = path.join(root, IMAGE_BUILD), partial = `${folder}.partial-${process.pid}`;
    if (await access(folder).then(() => true, () => false)) return folder;
    await rm(partial, { recursive: true, force: true });
    await mkdir(partial, { recursive: true, mode: 0o700 });
    try {
      await Promise.all(Object.entries(IMAGE_FILES).map(([name, expectedHex]) =>
        download({ url: `${IMAGE_URL}/${name}`, expectedHex, root, maxBytes: MOST_BYTES, attempts: undefined, options: {} }, (/** @type {string} */ file) => rename(file, path.join(partial, name)))));
      await rename(partial, folder);
    } finally { await rm(partial, { recursive: true, force: true }); }
    return folder;
  })().finally(() => { fetching = undefined; });
}

/**
 * Puts Apple's developer image on the iPhone, in place of the one of an older Xcode, with nothing else of the Runner on the phone meanwhile. The phone keeps it until it restarts, and Xcode goes on using the phone with it.
 * @param {string} id CoreDevice's name for the phone @param {() => Promise<string>} helper @param {{ folder?: () => Promise<string>, open?: typeof openTunnel, exec?: typeof run, alone?: typeof aloneOn, keep?: typeof keepingTunnel, settle?: () => Promise<unknown> }} [deps]
 */
export async function putImage(id, helper, { folder = imageFolder, open = openTunnel, exec = run, alone = aloneOn, keep = keepingTunnel, settle = () => delay(SETTLE_MS) } = {}) {
  const [program, image] = await Promise.all([helper(), folder()]);
  await alone(id, () => keep(id, async () => {
    // A phone with no image has nothing to take off.
    await exec(program, ['unmount', ...await open(id, { inside: true })], INSTALL_MS).catch(() => {});
    await settle();
    await exec(program, ['install', ...await open(id, { inside: true }), image], INSTALL_MS);
  }));
}
