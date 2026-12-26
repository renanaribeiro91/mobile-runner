import { createPhoneMirror } from '../../../../contexts/devices/application/mirroring/phone-mirror.mjs';
import { mirroredPhones } from '../../../../contexts/devices/domain/mirroring/mirrored-phones.mjs';
import { reconnectWireless } from '../../../../contexts/devices/infrastructure/android/adb/adb-address.mjs';
import { connectedPhones } from '../../../../contexts/devices/infrastructure/inventory/list/device-targets.mjs';
import { captureCable, startCableScreen } from '../../../../contexts/devices/infrastructure/ios/cable/cable-screen.mjs';
import { createMirroring } from '../../../../contexts/devices/infrastructure/ios/mirroring/mirroring.mjs';
import { startMjpegStream } from '../../../../contexts/devices/infrastructure/screen/stream/mjpeg-stream.mjs';
import { startScreenStream } from '../../../../contexts/devices/infrastructure/screen/stream/screen-stream.mjs';
import { startStillScreen } from '../../../../contexts/devices/infrastructure/screen/stream/still-screen.mjs';
import { androidTool } from '../../../../contexts/toolchain/infrastructure/android/android-sdk.mjs';
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';

/** Phones shown on the Mirroring tab, with no session. */
export function createPhoneMirroring(core) {
  /** The picture of the iPhone Mirroring app; while the app is not ready the window waits and says what the person does. */
  async function mirroringShot(app, purpose, otherWay) {
    try { return await app.screenshot(); }
    catch (error) {
      if (!String(error?.code).startsWith('MIRRORING_')) throw error;
      throw new RunnerError(error.code, { ...error.details, pending: true, reason: `${purpose}, ${error.details?.reason ?? 'abra o app iPhone Mirroring'}. ${otherWay}` });
    }
  }
  /** A real iPhone as this computer sees it now: its name and whether it is on the cable. */
  const iphoneNow = async id => (await connectedPhones('ios')).find(phone => phone.id === id && phone.state === 'ATTACHED');
  /** The picture of an iPhone on the cable (PNG), with nothing opened on it; undefined when it is not on the cable. */
  async function cablePicture(id) {
    const phone = await iphoneNow(id);
    return phone?.connection === 'usb' ? captureCable(phone.name) : undefined;
  }
  let mirroringApp;
  const phoneMirror = createPhoneMirror({
    list: async () => {
      // One platform whose tool fails never hides the phones of the other.
      const looks = await Promise.allSettled([connectedPhones('android'), connectedPhones('ios')]);
      const failed = looks.filter(look => look.status === 'rejected');
      if (failed.length === looks.length) throw failed[0].reason;
      const [android, ios] = looks.map(look => look.status === 'fulfilled' ? look.value : []);
      return mirroredPhones({ android, ios });
    },
    reach: async id => reconnectWireless(await androidTool('adb'), id),
    androidStream: (id, emit) => startScreenStream('android', id, emit),
    // Found by the phone the agent was made for: a session still opening has the agent long before its state says which device it uses.
    sessionAgent: id => [...core.iphoneAgent.sessionWda.values()].find(({ device, wda }) => device === id && !wda.ended())?.wda,
    automatorAllowed: () => core.control.generalMayAct(),
    cableStream: (name, emit) => startCableScreen({ name, emit }),
    createAgent: id => core.iphoneAgent.physicalAgent(id, { aside: true }),
    agentStream: startMjpegStream,
    mirroringStream: emit => startStillScreen({ emit, interactive: false,
      capture: async () => Buffer.from(await mirroringShot(mirroringApp ??= createMirroring(), 'Para ver este iPhone pelo Wi-Fi', 'Ou conecte o cabo: a tela aparece sozinha.'), 'base64') }),
    post: (deviceId, frame) => core.window.emit('device.screen', { deviceId, ...frame }),
    askWindow: request => core.window.windowTasks.ask('mirror', request),
  });

  return { phoneMirror, mirroringShot, iphoneNow, cablePicture };
}
