// @ts-check
import { captureHelper, startHelperScreen } from '../helper/helper-picture.mjs';
import { ensureHelper } from '../mirroring/mirroring-helper.mjs';
import { CABLE_SOURCE } from './cable-helper.mjs';
import { FRAMES_PER_SECOND, SILENT_MS, FIRST_MS, CAUSES } from './cable-screen.constants.mjs';

const causeOf = (/** @type {string} */ said) => CAUSES[said.trim().split('\n').at(-1) ?? ''] ?? 'DEVICE_UNREACHABLE';
/** Compiled once per version; asking ahead leaves nothing to wait for when the phone is shown. */
export const cableHelper = () => ensureHelper({ source: CABLE_SOURCE });

/** The live screen of an iPhone on the cable. @param {{ name: string, emit: (frame: any) => void, helper?: () => Promise<string>, start?: any }} options */
export const startCableScreen = ({ name, emit, helper = cableHelper, start }) =>
  startHelperScreen({ helper, args: [name, String(FRAMES_PER_SECOND)], causeOf, emit, silentMs: SILENT_MS, firstMs: FIRST_MS, start });

/** One picture (PNG) of an iPhone on the cable, with nothing opened on it. @param {string} name @param {{ helper?: () => Promise<string>, run?: any }} [deps] */
export const captureCable = (name, { helper = cableHelper, run } = {}) => captureHelper({ helper, args: [name, 'png'], causeOf, firstMs: FIRST_MS, run });
