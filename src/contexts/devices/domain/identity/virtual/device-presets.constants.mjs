// @ts-check
import catalog from '../../../../../contracts/devices/device-presets.json' with { type: 'json' };

/** The devices the browser session can pretend to be: one file, `src/contracts/devices/device-presets.json`. @type {import('./device-presets.mjs').DevicePreset[]} */
export const DEVICE_PRESETS = catalog.devices;
