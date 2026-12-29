import { setTimeout as delay } from 'node:timers/promises';
import { startControlScreen } from '../../../../contexts/devices/application/session/control/control-screen.mjs';
import { showWifiIphone } from '../../../../contexts/devices/application/connection/wifi-iphone.mjs';
import { watchIphone } from '../../../../contexts/devices/application/connection/iphone-watch.mjs';
import { controlReady } from '../../../../contexts/devices/domain/identity/state/device-states.mjs';
import { isPhysicalIos } from '../../../../contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { startCableScreen } from '../../../../contexts/devices/infrastructure/ios/cable/cable-screen.mjs';
import { startMjpegStream } from '../../../../contexts/devices/infrastructure/screen/stream/mjpeg-stream.mjs';
import { captureScreen } from '../../../../contexts/devices/infrastructure/screen/capture/screen-capture.mjs';
import { startStillScreen } from '../../../../contexts/devices/infrastructure/screen/stream/still-screen.mjs';

/**
 * Where the picture of an iPhone or Simulator comes from, the same as on the Mirroring page: this computer, the iPhone's own screen, the cable or the phone's own Screen Mirroring. Showing it opens nothing on it, and an open control never takes the place of a live video.
 * An iPhone with no cable that chose this computer in its Screen Mirroring is seen by that video before anything else: `mixed` says the picture may not be the control's, so a touch on it is measured.
 */
export function createIosScreenSources(core) {
  function open(sessionId, live, emit) {
    const { platform, device } = live;
    core.control.prepareControl(sessionId, platform, device.id);
    core.control.hand.warm(sessionId);
    const byControl = controlReady(core.control.controlNow(sessionId));
    const control = send => startControlScreen({ source: () => core.control.controls.screenOf(sessionId)(), stream: startMjpegStream, emit: send, wait: delay });
    // The Simulator is shown by this computer from the first moment, touch included; its control still types, reads and answers the agent.
    if (!isPhysicalIos(device.id) && core.simulators.shows(device.id)) return { stream: core.simulators.show(device.id, emit), byControl: true, mixed: true };
    if (!isPhysicalIos(device.id)) return byControl ? { stream: control(emit), byControl } : { stream: startStillScreen({ capture: () => captureScreen('ios', device.id, 'jpeg'), emit }) };
    return { byControl, mixed: true, stream: watchIphone({ look: () => core.mirror.iphoneNow(device.id), emit, wait: delay,
      direct: send => core.iphones.show(device.id, send),
      cable: (name, send) => startCableScreen({ name, emit: send }),
      wifi: (name, send) => showWifiIphone({ name, receiver: core.mirror.receiver, emit: send, ...(controlReady(core.control.controlNow(sessionId)) ? { reserve: control } : {}) }) }) };
  }

  return { open };
}
