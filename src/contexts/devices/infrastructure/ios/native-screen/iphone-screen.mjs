// @ts-check
import { readFile } from 'node:fs/promises';
import { vendoredFile } from '../../../../../shared/files/content/vendored-file.mjs';
import { offersScreen } from '../../../domain/identity/iphone/iphone-view.mjs';
import { coreDeviceId } from '../device/devicectl/physical-iphone.mjs';
import { startHelperScreen } from '../helper/helper-picture.mjs';
import { createTouchedScreens } from '../helper/touched-screens.mjs';
import { putImage } from './iphone-image.mjs';
import { FIRST_MS, REST_MS, SILENT_MS } from './iphone-screen.constants.mjs';
import { holdTunnel, openTunnel } from './iphone-tunnel.mjs';
import { readParts } from './screen-parts.mjs';

const VENDOR = new URL('../../../../../../vendor/iphone/', import.meta.url);

/** The program that talks to the iPhone's screen, for this Mac's processor. */
export async function iphoneHelper(directory = VENDOR, arch = process.arch) {
  const { programs } = JSON.parse(await readFile(new URL('iphone-screen.json', directory), 'utf8'));
  const { file, sha256 } = programs[arch];
  return vendoredFile(file, directory, sha256);
}

/**
 * The iPhones shown by their own screen service, and the finger on them, over the cable or the Wi-Fi: no app on the phone, no automator and nothing for the person to choose there.
 * A phone that lacks Apple's developer image of Xcode 27 receives it first, unless `inUse` says its control is open, which that would close.
 * @param {{ inUse?: (id: string) => boolean, helper?: () => Promise<string>, tunnel?: (id: string) => Promise<string[]>, hold?: (id: string) => () => void, prepare?: (id: string, helper: () => Promise<string>) => Promise<void>, start?: any, now?: () => number }} [deps]
 */
export function createIphoneScreens({ inUse = () => false, helper = iphoneHelper, tunnel = openTunnel, hold = holdTunnel, prepare = putImage, start, now = Date.now } = {}) {
  /** Until when each iPhone is shown another way. @type {Map<string, number>} */
  const resting = new Map();
  /** One phone shown in two places is prepared once. @type {Map<string, Promise<void>>} */
  const preparing = new Map();
  const ready = (/** @type {string} */ id) => {
    const work = preparing.get(id) ?? prepare(coreDeviceId(id), helper).finally(() => preparing.delete(id));
    preparing.set(id, work);
    return work;
  };

  const screens = createTouchedScreens({ open(id, { emit, onSaid }) {
    const device = coreDeviceId(id);
    let over = false, painted = false;
    /** @type {{ stop: () => void, write: (text: string) => void }} */
    let screen;
    let release = () => {};
    const end = (/** @type {any} */ frame) => { if (over) return; over = true; release(); emit(frame); };
    const show = (/** @type {boolean} */ prepared) => {
      screen = startHelperScreen({ helper, args: async () => ['show', ...await tunnel(device)], read: readParts, silentMs: SILENT_MS, firstMs: FIRST_MS, onSaid, start,
        causeOf: said => said.trim().split('\n').at(-1) === 'image' ? 'image' : 'DEVICE_UNREACHABLE',
        emit(frame) {
          if (over) return;
          if (frame.kind === 'end' && frame.reason === 'image') {
            if (prepared || inUse(id)) { resting.set(id, now() + REST_MS); end({ kind: 'end', reason: 'DEVICE_UNREACHABLE' }); return; }
            ready(id).then(() => { if (!over) show(true); }, () => { resting.set(id, now() + REST_MS); end({ kind: 'end', reason: 'DEVICE_UNREACHABLE' }); });
            return;
          }
          if (frame.kind === 'end') { end(frame); return; }
          if (!painted && frame.kind === 'video') { painted = true; release = hold(device); }
          emit(frame);
        } });
    };
    show(false);
    return { stop() { over = true; release(); screen.stop(); }, write: text => screen.write(text) };
  } });

  return {
    ...screens,
    /** Whether this iPhone is shown this way now. @param {{ id: string, ios?: number }} phone */
    offered({ id, ios }) {
      if (!offersScreen({ ios })) return false;
      const until = resting.get(id);
      if (until && now() < until) return false;
      if (until) { resting.delete(id); screens.again(id); }
      if (screens.shows(id)) return true;
      resting.set(id, now() + REST_MS);
      return false;
    },
  };
}
