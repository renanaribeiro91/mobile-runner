import { setTimeout as delay } from 'node:timers/promises';
import { OPS } from '../../../../contexts/devices/application/session/control/device-control.constants.mjs';
import { adbRunner } from '../../../../contexts/devices/infrastructure/android/adb/adb-devices.mjs';
import { sendInput } from '../../../../contexts/devices/infrastructure/android/adb/adb-input.mjs';
import { createAndroidInput } from '../../../../contexts/devices/infrastructure/android/control/input/android-input.mjs';
import { createAndroidNative } from '../../../../contexts/devices/infrastructure/android/control/native/android-native.mjs';
import { createAndroidOps } from '../../../../contexts/devices/infrastructure/android/control/operations/ops-android.mjs';
import { stillRunning } from '../../../../contexts/devices/infrastructure/app/app-status.mjs';
import { terminateApp } from '../../../../contexts/devices/infrastructure/app/app-launch.mjs';
import { coreDeviceId } from '../../../../contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { devicectl } from '../../../../contexts/devices/infrastructure/ios/device/devicectl/devicectl.mjs';
import { createIosDevice } from '../../../../contexts/devices/infrastructure/ios/control/device/ios-device.mjs';
import { createIosNative, withNativeGestures } from '../../../../contexts/devices/infrastructure/ios/control/native/ios-native.mjs';
import { createMirroring } from '../../../../contexts/devices/infrastructure/ios/mirroring/mirroring.mjs';
import { createDevicectlOps } from '../../../../contexts/devices/infrastructure/ios/device/devicectl/ops-devicectl.mjs';
import { createSimctlOps } from '../../../../contexts/devices/infrastructure/ios/simulator/operations/ops-simctl.mjs';
import { simctlRunner } from '../../../../contexts/devices/infrastructure/ios/simulator/window/simulator.mjs';
import { captureRenderedScreen } from '../../../../contexts/devices/infrastructure/screen/capture/screen-capture.mjs';
import { createPageAttachment } from '../../../../contexts/devices/infrastructure/files/page-attachment.mjs';
import { createCdpPage } from '../../../../contexts/devices/infrastructure/web/page/cdp-page.mjs';
import { createWebOps } from '../../../../contexts/devices/infrastructure/web/operations/ops-web.mjs';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';

/** How each platform is seen and touched: the page, the native screen and the device's own operations. */
export function createControlAdapters(core) {
  const mirrors = new Map();
  const mirrorOf = sessionId => { if (!mirrors.has(sessionId)) mirrors.set(sessionId, createMirroring()); return mirrors.get(sessionId); };
  // The page of the app's WebView is the connection the recorder already holds: the controller rides on it, never opens another.
  function webAdapters(sessionId) {
    const command = (method, params) => core.window.webBridge.command(sessionId, method, params);
    return { web: createCdpPage({ command, live: true }), operations: createWebOps({ command }) };
  }
  /** The page of a native app's WebView, over the connection the session holds now. */
  const pageCommand = sessionId => (method, params) => {
    const page = core.sessions.coordinator.pageOf(sessionId);
    return page ? page.command(method, params) : Promise.reject(new RunnerError('WEBVIEW_NOT_DEBUGGABLE'));
  };
  const appPage = sessionId => createCdpPage({ command: pageCommand(sessionId) });
  const attachTo = sessionId => createPageAttachment({ command: pageCommand(sessionId) });
  function androidAdapters(sessionId, device) {
    const web = appPage(sessionId);
    const adb = adbRunner(device);
    // Gestures ride on a server kept running on the device; when it cannot be had the plain `adb shell input` takes over and the session's log says why, once.
    const injector = core.control.injectorOf(sessionId, device);
    const input = createAndroidInput({ injector, sleep: delay, fallback: action => sendInput('android', device, action),
      report: reason => void core.notes.noticeInSession(sessionId, 'TOUCH_INJECTOR_UNAVAILABLE', `Os toques seguem funcionando neste aparelho, só um pouco mais devagar, porque o toque rápido não ficou pronto. Motivo: ${reason}.`) });
    if (core.control.androidWantsTouch(sessionId)) void injector.warm();
    return { native: createAndroidNative({ adb, input: input.input, touch: input.touch, liveTouch: input.live, web, note: core.notes.unlockNote(sessionId),
      capture: async () => (await captureRenderedScreen('android', device)).toString('base64') }), web, operations: createAndroidOps({ adb, emulator: device.startsWith('emulator-'), appId: () => core.sessions.coordinator.get(sessionId)?.artifact?.appId, attach: attachTo(sessionId) }), close: () => injector.stop(), warm: () => void injector.warm() };
  }
  // A Simulator is driven by WebDriverAgent (built once, started with the session) and changed with simctl; the app's WebView rides on the recorder's Web Inspector page.
  function iosSimulatorAdapters(sessionId, device, appId) {
    const wda = core.control.wdaOf(sessionId, () => core.iphoneAgent.simulatorWda(sessionId, device));
    if (core.control.engaged.has(sessionId)) wda.warm();
    const reader = appPage(sessionId);
    const native = createIosNative({ wda, web: reader, appId, hand: { touch: (...finger) => core.simulators.touch(device, ...finger), live: () => core.simulators.canTouch(device) }, note: core.notes.unlockNote(sessionId), capture: async () => (await captureRenderedScreen('ios', device)).toString('base64') });
    return { native, web: withNativeGestures(reader, native), operations: createSimctlOps({ simctl: simctlRunner(device), appId, attach: attachTo(sessionId) }), close: () => wda.stop(), screen: () => wda.screen(), warm: () => wda.warm() };
  }
  function physicalIosAdapters(sessionId, device, appId) {
    const wda = core.control.wdaOf(sessionId, () => core.iphoneAgent.physicalWda(sessionId, device));
    if (core.control.engaged.has(sessionId)) wda.warm();
    const reader = appPage(sessionId);
    const native = createIosNative({ wda, web: reader, appId, physical: true, hand: { touch: (...finger) => core.iphones.touch(device, ...finger), live: () => core.iphones.canTouch(device) }, note: core.notes.unlockNote(sessionId), capture: async () => (await (await wda.ready()).screenshot()) });
    const pair = createIosDevice({ wda, native, web: withNativeGestures(reader, native), mirroring: mirrorOf(sessionId), ops: OPS });
    return { ...pair, close: () => wda.stop(), screen: () => wda.screen(), warm: () => wda.warm(),
      operations: createDevicectlOps({ devicectl, deviceId: coreDeviceId(device), appId, attach: attachTo(sessionId), terminate: app => terminateApp('ios', device, app), running: app => stillRunning('ios', device, app) }) };
  }

  return { webAdapters, androidAdapters, physicalIosAdapters, iosSimulatorAdapters, mirrors };
}
