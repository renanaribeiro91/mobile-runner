import { adbRunner } from '../../../../../contexts/devices/infrastructure/android/adb/adb-devices.mjs';
import { createTouchInjector } from '../../../../../contexts/devices/infrastructure/android/control/touch/touch-injector.mjs';
import { isPhysicalIos } from '../../../../../contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { androidTool } from '../../../../../contexts/toolchain/infrastructure/android/android-sdk.mjs';

/**
 * The device control a session starts preparing as soon as its device is known, while the app still builds: the iPhone's WebDriverAgent or the Android touch server.
 * The controller adopts it when it opens. `controls` is the registry, which opens with what was prepared here.
 */
export function createPreparedControls(core, { controls }) {
  const preparedWda = new Map();
  const preparedInjectors = new Map();
  const wdaOf = (sessionId, create) => { const held = preparedWda.get(sessionId); preparedWda.delete(sessionId); return held ?? create(); };
  const injectorOf = (sessionId, device) => { const held = preparedInjectors.get(sessionId); preparedInjectors.delete(sessionId); return held ?? androidInjector(device); };
  const androidInjector = device => createTouchInjector({ device, adb: () => androidTool('adb'), exec: adbRunner(device) });
  const releasePrepared = sessionId => {
    const held = [preparedWda, preparedInjectors].map(prepared => { const one = prepared.get(sessionId); prepared.delete(sessionId); return one; }).filter(Boolean);
    return held.length ? Promise.all(held.map(one => one.stop())) : undefined;
  };
  function warmControl(sessionId, platform, device) {
    // Asked again when the app installs: one that failed while the app built gets its new try now, not when the screen is opened.
    const held = preparedWda.get(sessionId) ?? preparedInjectors.get(sessionId);
    if (held) { void held.warm(); return; }
    if (controls().peek(sessionId)) { controls().warm(sessionId); return; }
    if (platform === 'android') { const injector = androidInjector(device); preparedInjectors.set(sessionId, injector); void injector.warm(); return; }
    if (platform !== 'ios') return;
    const wda = isPhysicalIos(device) ? core.iphoneAgent.physicalWda(sessionId, device) : core.iphoneAgent.simulatorWda(sessionId, device);
    preparedWda.set(sessionId, wda);
    wda.warm();
  }

  return { warmControl, wdaOf, injectorOf, releasePrepared };
}
