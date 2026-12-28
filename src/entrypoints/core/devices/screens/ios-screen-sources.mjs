import { setTimeout as delay } from 'node:timers/promises';
import { startControlScreen } from '../../../../contexts/devices/application/session/control/control-screen.mjs';
import { showWifiIphone } from '../../../../contexts/devices/application/connection/wifi-iphone.mjs';
import { watchIphone } from '../../../../contexts/devices/application/connection/iphone-watch.mjs';
import { controlReady } from '../../../../contexts/devices/domain/identity/state/device-states.mjs';
import { isPhysicalIos } from '../../../../contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { startCableScreen } from '../../../../contexts/devices/infrastructure/ios/cable/cable-screen.mjs';
import { startWifiScreen } from '../../../../contexts/devices/infrastructure/ios/wifi/wifi-screen.mjs';
import { startMjpegStream } from '../../../../contexts/devices/infrastructure/screen/stream/mjpeg-stream.mjs';
import { captureScreen } from '../../../../contexts/devices/infrastructure/screen/capture/screen-capture.mjs';
import { startStillScreen } from '../../../../contexts/devices/infrastructure/screen/stream/still-screen.mjs';

/**
 * Where the picture of an iPhone or Simulator comes from: its control once open, else this computer, the cable or the phone's own pictures. Showing it opens nothing on it.
 * An iPhone with no cable that chose this computer in its Screen Mirroring is seen by that video before anything else: `mixed` says the picture may not be the control's, so a touch on it is measured.
 */
export function createIosScreenSources(core) {
  function open(sessionId, live, emit) {
    const { platform, device } = live;
    core.control.prepareControl(sessionId, platform, device.id);
    const byControl = controlReady(core.control.controlNow(sessionId));
    const control = send => startControlScreen({ source: () => core.control.controls.screenOf(sessionId)(), stream: startMjpegStream, emit: send, wait: delay });
    if (!isPhysicalIos(device.id)) return byControl ? { stream: control(emit), byControl } : { stream: startStillScreen({ capture: () => captureScreen('ios', device.id, 'jpeg'), emit }) };
    const or = other => send => controlReady(core.control.controlNow(sessionId)) ? control(send) : other(send);
    return { byControl, mixed: true, stream: watchIphone({ look: () => core.mirror.iphoneNow(device.id), emit, wait: delay,
      cable: (name, send) => or(emit => startCableScreen({ name, emit }))(send),
      wifi: (name, send) => showWifiIphone({ name, receiver: core.mirror.receiver, emit: send, reserve: or(emit => startWifiScreen({ id: device.id, emit })) }) }) };
  }

  return { open };
}
