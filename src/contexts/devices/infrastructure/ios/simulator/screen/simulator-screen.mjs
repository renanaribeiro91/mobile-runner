// @ts-check
import { startHelperScreen } from '../../helper/helper-picture.mjs';
import { createTouchedScreens } from '../../helper/touched-screens.mjs';
import { ensureHelper } from '../../mirroring/mirroring-helper.mjs';
import { SIMULATOR_SOURCE } from './simulator-helper.mjs';
import { FIRST_MS, FRAMES_PER_SECOND, SILENT_MS } from './simulator-screen.constants.mjs';

/** Compiled once per version; asking ahead leaves nothing to wait for when the Simulator is shown. */
const simulatorHelper = () => ensureHelper({ source: SIMULATOR_SOURCE });

/** The Simulators shown straight from this computer, and the finger on them. @param {{ helper?: () => Promise<string>, start?: any }} [deps] */
export function createSimulatorScreens({ helper = simulatorHelper, start } = {}) {
  const screens = createTouchedScreens({ open: (udid, how) => startHelperScreen({ ...how, helper, args: [udid, String(FRAMES_PER_SECOND)], causeOf: () => 'DEVICE_UNREACHABLE', silentMs: SILENT_MS, firstMs: FIRST_MS, start }) });
  return { ...screens, warm: () => void helper().catch(() => {}) };
}
