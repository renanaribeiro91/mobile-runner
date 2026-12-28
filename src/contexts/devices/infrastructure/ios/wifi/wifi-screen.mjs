// @ts-check
import { iosDeviceFailure } from '../../connection/failures/device-failures.mjs';
import { coreDeviceId, physicalHardware } from '../device/devicectl/physical-iphone.mjs';
import { captureHelper } from '../helper/helper-picture.mjs';
import { ensureHelper } from '../mirroring/mirroring-helper.mjs';
import { WIFI_ARGS, WIFI_FILES, WIFI_SOURCE } from './wifi-helper.mjs';
import { FIRST_IOS, FIRST_MS } from './wifi-screen.constants.mjs';

/** Compiled once per version. */
const wifiHelper = () => ensureHelper({ source: WIFI_SOURCE, files: WIFI_FILES, args: WIFI_ARGS });

const causeOf = (/** @type {string} */ id, /** @type {typeof physicalHardware} */ hardware) => async (/** @type {string} */ said) => {
  const ios = (await hardware(id).catch(() => undefined))?.ios;
  return ios && ios < FIRST_IOS ? 'IPHONE_WIFI_OLD_IOS' : iosDeviceFailure({ stderr: said }, 'DEVICE_UNREACHABLE').code;
};

/** @typedef {{ helper?: () => Promise<string>, hardware?: typeof physicalHardware }} Deps */

/** One picture (PNG) of an iPhone on the same Wi-Fi. @param {string} id @param {{ run?: any } & Deps} [deps] */
export const captureWifi = (id, { run, helper = wifiHelper, hardware = physicalHardware } = {}) =>
  captureHelper({ helper, args: [coreDeviceId(id)], causeOf: causeOf(id, hardware), firstMs: FIRST_MS, run });
