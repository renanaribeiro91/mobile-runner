// @ts-check
import { writeFile } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { isPhysicalIos } from '../../../devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { stampOf } from './evidence-session.mjs';

/** The screen of a live session: looked at, or saved in the session's evidence. */
export function createScreenshots({ session: { liveSession, nativeDevice, store }, captureScreen, controlScreen, now }) {
  /** The picture of the live screen as a PNG, without saving it or switching the device control on (`start` false). */
  async function screenOf(/** @type {string} */ sessionId, /** @type {boolean} */ start) {
    const session = liveSession(sessionId);
    // The browser and a physical iPhone have no capture command; their picture comes from the screen control (base64 PNG), the one device_observe shows.
    const fromControl = session.platform === 'web' || Boolean(session.device?.id && isPhysicalIos(session.device.id));
    if (fromControl && !controlScreen) throw new RunnerError('CAPTURE_UNSUPPORTED');
    return fromControl ? Buffer.from(await /** @type {NonNullable<typeof controlScreen>} */ (controlScreen)(sessionId, { start }), 'base64') : await captureScreen(session.platform, nativeDevice(session));
  }

  /** Looks at the screen now: nothing is saved and nothing is started. */
  async function view(/** @type {string} */ sessionId) {
    return { dataUrl: `data:image/png;base64,${(await screenOf(sessionId, false)).toString('base64')}` };
  }

  async function capture(/** @type {string} */ sessionId) {
    const png = await screenOf(sessionId, true);
    const file = path.join(await store(sessionId, 'captures'), `${stampOf(now())}.png`);
    await writeFile(file, png, { mode: 0o600, flag: 'wx' });
    return { file, dataUrl: `data:image/png;base64,${png.toString('base64')}` };
  }

  return { view, capture };
}
