import { createPhoneMirror } from '../../contexts/devices/application/phone-mirror.mjs';
import { mirroredPhones } from '../../contexts/devices/domain/mirrored-phones.mjs';
import { connectedPhones } from '../../contexts/devices/infrastructure/device-targets.mjs';
import { createMirroring } from '../../contexts/devices/infrastructure/ios/mirroring.mjs';
import { signingTeams } from '../../contexts/devices/infrastructure/ios/signing-team.mjs';
import { startMjpegStream } from '../../contexts/devices/infrastructure/mjpeg-stream.mjs';
import { startScreenStream } from '../../contexts/devices/infrastructure/screen-stream.mjs';
import { startStillScreen } from '../../contexts/devices/infrastructure/still-screen.mjs';
import { RunnerError } from '../../shared/domain/errors.mjs';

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
  let mirroringApp;
  const phoneMirror = createPhoneMirror({
    list: async () => {
      // One platform whose tool fails never hides the phones of the other.
      const looks = await Promise.allSettled([connectedPhones('android'), connectedPhones('ios')]);
      const failed = looks.filter(look => look.status === 'rejected');
      if (failed.length === looks.length) throw failed[0].reason;
      const [android, ios] = looks.map(look => look.status === 'fulfilled' ? look.value : []);
      return mirroredPhones({ android, ios, signed: !ios.length || (await signingTeams().catch(() => [])).length > 0 });
    },
    androidStream: (id, emit) => startScreenStream('android', id, emit),
    // Found by the phone the agent was made for: a session still opening has the agent long before its state says which device it uses.
    sessionAgent: id => [...core.iphoneAgent.sessionWda.values()].find(({ device, wda }) => device === id && !wda.ended())?.wda,
    controlForAll: () => core.control.general(),
    createAgent: id => core.iphoneAgent.physicalAgent(id, { aside: true }),
    agentStream: startMjpegStream,
    mirroringStream: emit => startStillScreen({ emit, interactive: false,
      capture: async () => Buffer.from(await mirroringShot(mirroringApp ??= createMirroring(), 'Para espelhar este iPhone sem uma conta Apple no Xcode', 'Ou entre com a sua conta Apple nos Ajustes do Xcode, na aba Contas.'), 'base64') }),
    post: (deviceId, frame) => core.window.emit('device.screen', { deviceId, ...frame }),
    askWindow: request => core.window.windowTasks.ask('mirror', request),
  });

  return { phoneMirror, mirroringShot };
}
