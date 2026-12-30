import { isPhysicalIos, physicalUdid } from '../../../../../devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { simulatorAppProcess } from '../../../../../devices/infrastructure/app/app-status.mjs';
import { androidTool } from '../../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { startAndroidObserver } from '../../native/android/android-webview.mjs';
import { startIosObserver } from '../../native/ios/ios-inspector.mjs';
import { openSimulatorSocket } from '../../native/ios/ios-inspector-socket.mjs';
import { openDeviceSocket } from '../../../../../devices/infrastructure/ios/device/socket/ios-device-socket.mjs';
import { startNativeLog } from '../../native/log/native-log.mjs';
import { run as runTool } from '../../../../../devices/infrastructure/connection/command/device-command.mjs';

const run = (file, args, timeout = 10000) => runTool(file, args, timeout);

/**
 * Starts recording the console and the network of the app a native session launched, with the transport its platform
 * offers (Android DevTools socket, Simulator or iPhone Web Inspector). All of them feed the same collector. The returned
 * `stop()` ends the recording and removes anything it set up (the adb forward, the inspector socket); `page()` is the page connection
 * the recording shares with the controller, while the app's WebView is attached.
 * @param {{ platform: 'android' | 'ios', device: string, appId: string, record(events: object[]): void, log(message: string): void,
 *   onUnavailable(): void, onPage?(attached: boolean): void, signal?: AbortSignal }} options
 */
export function startAppObserver({ platform, device, appId, record, log, onUnavailable, onPage, signal }) {
  // The device's own log, filtered to the app, rides along as the "Nativo" origin.
  const native = startNativeLog({ platform, device, appId, simulator: !isPhysicalIos(device), record, signal });
  const observer = startWebObserver({ platform, device, appId, record, log, onUnavailable, onPage, signal });
  return { ...observer, async stop() { await Promise.allSettled([native.stop(), observer.stop()]); } };
}

function startWebObserver({ platform, device, appId, record, log, onUnavailable, onPage, signal }) {
  if (platform === 'android') {
    let stopper;
    const ready = androidTool('adb').then(adb => { stopper = startAndroidObserver({ adb, serial: device, appId, run, record, log, onPage, onUnavailable, signal }); }).catch(() => {});
    return { async stop() { await ready; await stopper?.stop(); }, page: () => stopper?.page() };
  }
  const openSocket = isPhysicalIos(device)
    ? async () => { const udid = await physicalUdid(device); if (!udid) throw new Error('DEVICE_NOT_CONNECTED'); return openDeviceSocket({ udid }); }
    : () => openSimulatorSocket(run, { udid: device });
  // Only a physical iPhone can have Web Inspector switched off; the Simulator needs nothing.
  return startIosObserver({ openSocket, bundleId: appId, record, log, onPage, signal, ...(isPhysicalIos(device) ? { onUnavailable } : { appPid: () => simulatorAppProcess(device, appId) }) });
}
