import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { run } from '../../connection/command/device-command.mjs';
import { deviceId } from '../../connection/command/device-command.constants.mjs';
import { avdNameOf } from '../adb/adb-devices.mjs';
import { avdHeadless } from './avd.mjs';

/** Shuts an emulator down. */
export async function powerOffEmulator(device, { adb, exec = run } = {}) {
  requireCondition(deviceId.test(device) && device.startsWith('emulator-'), 'DEVICE_ACTION_UNAVAILABLE');
  await exec(adb ?? await androidTool('adb'), ['-s', device, 'emu', 'kill'], 10000);
}

/** Whether a running emulator already has a window of its own (one the person started, or this one after it was shown). */
export async function emulatorHasWindow(serial) {
  const name = await avdNameOf(await androidTool('adb'), serial);
  return Boolean(name) && !(await avdHeadless(name));
}
