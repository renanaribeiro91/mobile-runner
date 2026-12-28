import { setTimeout as delay } from 'node:timers/promises';
import { startControlScreen } from '../../../../contexts/devices/application/session/control/control-screen.mjs';
import { watchIphone } from '../../../../contexts/devices/application/connection/iphone-watch.mjs';
import { controlReady } from '../../../../contexts/devices/domain/identity/state/device-states.mjs';
import { pictureCause } from '../../../../contexts/devices/domain/screen/picture/picture-retries.mjs';
import { isPhysicalIos } from '../../../../contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { startCableScreen } from '../../../../contexts/devices/infrastructure/ios/cable/cable-screen.mjs';
import { startWifiScreen } from '../../../../contexts/devices/infrastructure/ios/wifi/wifi-screen.mjs';
import { startMjpegStream } from '../../../../contexts/devices/infrastructure/screen/stream/mjpeg-stream.mjs';
import { captureScreen } from '../../../../contexts/devices/infrastructure/screen/capture/screen-capture.mjs';
import { startStillScreen } from '../../../../contexts/devices/infrastructure/screen/stream/still-screen.mjs';

/** Where the picture of an iPhone or Simulator comes from: its control once open, else this computer, the cable or the phone's own pictures. Showing it opens nothing on it. */
export function createIosScreenSources(core) {
  function open(sessionId, live, emit) {
    const { platform, device } = live;
    core.control.prepareControl(sessionId, platform, device.id);
    if (controlReady(core.control.controlNow(sessionId))) return { stream: startControlScreen({ source: () => core.control.controls.screenOf(sessionId)(), stream: startMjpegStream, emit, wait: delay }), byControl: true };
    if (!isPhysicalIos(device.id)) return { stream: startStillScreen({ capture: () => captureScreen('ios', device.id, 'jpeg'), emit }) };
    return { stream: watchIphone({ look: () => core.mirror.iphoneNow(device.id), cable: (name, send) => startCableScreen({ name, emit: send }), wifi: send => startWifiScreen({ id: device.id, emit: send }), emit, explain: pictureCause, wait: delay }) };
  }

  return { open };
}
