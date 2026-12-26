import { setTimeout as delay } from 'node:timers/promises';
import { startControlScreen } from '../../../../contexts/devices/application/session/control/control-screen.mjs';
import { watchIphone } from '../../../../contexts/devices/application/connection/iphone-watch.mjs';
import { controlMayOpen, controlReady } from '../../../../contexts/devices/domain/identity/state/device-states.mjs';
import { iphoneView } from '../../../../contexts/devices/domain/identity/iphone/iphone-view.mjs';
import { pictureCause } from '../../../../contexts/devices/domain/screen/picture/picture-retries.mjs';
import { isPhysicalIos } from '../../../../contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { startCableScreen } from '../../../../contexts/devices/infrastructure/ios/cable/cable-screen.mjs';
import { signingTeams } from '../../../../contexts/devices/infrastructure/ios/device/signing/team-certificates.mjs';
import { startMjpegStream } from '../../../../contexts/devices/infrastructure/screen/stream/mjpeg-stream.mjs';
import { captureScreen } from '../../../../contexts/devices/infrastructure/screen/capture/screen-capture.mjs';
import { startStillScreen } from '../../../../contexts/devices/infrastructure/screen/stream/still-screen.mjs';

/** Where the picture of an iPhone or Simulator comes from: its control, this computer, the cable or Apple's app. */
export function createIosScreenSources(core) {
  async function open(sessionId, live, emit, current) {
    const { platform, device } = live;
    core.control.prepareControl(sessionId, platform, device.id);
    const control = core.control.controlNow(sessionId);
    const automator = controlReady(control);
    if (automator) return { stream: startIosScreen(sessionId, emit), byControl: true };
    if (!isPhysicalIos(device.id)) return { stream: startStillScreen({ capture: () => captureScreen('ios', device.id, 'jpeg'), emit }) };
    const [phone, teams] = await Promise.all([core.mirror.iphoneNow(device.id).catch(() => undefined), signingTeams().catch(() => [])]);
    if (iphoneView({ connection: phone?.connection, touch: true, automatorOff: !controlMayOpen(control) || !teams.length }) !== 'automator') return { stream: watchPhone(sessionId, device.id, emit) };
    if (!current()) return undefined;
    core.control.engage(sessionId);
    return { stream: startIosScreen(sessionId, emit, appleScreen(sessionId)), byControl: true };
  }
  const appleScreen = sessionId => send => startStillScreen({ capture: async () => Buffer.from(await mirrorShot(sessionId), 'base64'), emit: send });
  /** The session's iPhone without its control: by the cable, else by Apple's app. */
  const watchPhone = (sessionId, device, emit) => watchIphone({ look: () => core.mirror.iphoneNow(device), cable: (name, send) => startCableScreen({ name, emit: send }),
    mirroring: appleScreen(sessionId), emit, explain: pictureCause, wait: delay });
  const mirrorShot = sessionId => core.mirror.mirroringShot(core.adapters.mirrorOf(sessionId), 'Para ver o iPhone aqui pelo Wi-Fi', 'Ou conecte o cabo: a tela aparece sozinha. O app continua funcionando no iPhone.');
  /** iPhone and Simulator screen: waits while WebDriverAgent is still being built or opened (saying so), then streams; a real failure or the deadline ends it with its cause. */
  const startIosScreen = (sessionId, emit, other) => startControlScreen({ other, source: () => core.control.controls.screenOf(sessionId)(), stream: startMjpegStream, emit, wait: delay });

  return { open };
}
