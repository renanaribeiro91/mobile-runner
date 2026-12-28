import { emulatorAttached } from '../../android/adb/adb-devices.mjs';
import { reversePort, reversedPorts } from '../../android/adb/adb-reverse.mjs';
import { installStamp } from '../../android/app/android-install.mjs';
import { emulatorHasWindow } from '../../android/emulator/emulator.mjs';
import { appInstalled, installApp, uninstallApp } from '../../app/app-install.mjs';
import { appStatus, stillRunning } from '../../app/app-status.mjs';
import { crashCause } from '../../app/crash-cause.mjs';
import { installAndLaunch, launchApp, terminateApp } from '../../app/app-launch.mjs';
import { deviceFacts, deviceIdentity, osVersion } from '../identity/device-identity.mjs';
import { ensureTarget, reopenEmulatorWithWindow, restartEmulator, shutdownTarget } from '../virtual/device-power.mjs';
import { devicePresent, chooseTarget, listTargets } from './device-targets.mjs';
import { closeSimulatorWindow, openSimulatorWindow, simulatorBooted, simulatorWindowOpen } from '../../ios/simulator/window/simulator.mjs';
import { screenshot } from '../../screen/capture/screen-capture.mjs';

/** Everything a session or an install asks of a device, in one place: tests hand in their own version of this same object. */
export const nativeDevices = Object.freeze({
  appInstalled, appStatus, chooseTarget, closeSimulatorWindow, crashCause, deviceFacts, deviceIdentity, emulatorAttached, emulatorHasWindow,
  devicePresent, ensureTarget, installAndLaunch, installApp, installStamp, launchApp, listTargets, openSimulatorWindow, osVersion, reopenEmulatorWithWindow,
  restartEmulator, reversePort, reversedPorts, screenshot, shutdownTarget, simulatorBooted, simulatorWindowOpen, stillRunning, terminateApp, uninstallApp,
});
