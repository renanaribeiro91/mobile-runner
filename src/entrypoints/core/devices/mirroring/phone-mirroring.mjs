import { lanAddress } from '../../../../contexts/device-route/infrastructure/dns/endpoint-resolver.mjs';
import { showWifiIphone } from '../../../../contexts/devices/application/connection/wifi-iphone.mjs';
import { createExpectedIphones } from '../../../../contexts/devices/application/mirroring/expected-iphones.mjs';
import { createPhoneMirror } from '../../../../contexts/devices/application/mirroring/phone-mirror.mjs';
import { airplaySteps } from '../../../../contexts/devices/domain/identity/iphone/airplay-steps.mjs';
import { iphoneView } from '../../../../contexts/devices/domain/identity/iphone/iphone-view.mjs';
import { computerProblem, mirroredPhones } from '../../../../contexts/devices/domain/mirroring/mirrored-phones.mjs';
import { onDevice, reconnectWireless, wifiPlace } from '../../../../contexts/devices/infrastructure/android/adb/adb-address.mjs';
import { wirelessStep } from '../../../../contexts/devices/infrastructure/android/wireless/adb-wireless.mjs';
import { prepareServer } from '../../../../contexts/devices/infrastructure/android/server/phone-server.mjs';
import { run } from '../../../../contexts/devices/infrastructure/connection/command/device-command.mjs';
import { answersAt, createWifiPresence } from '../../../../contexts/devices/infrastructure/connection/presence/wifi-presence.mjs';
import { connectedPhones } from '../../../../contexts/devices/infrastructure/inventory/list/device-targets.mjs';
import { createSavedPhones } from '../../../../contexts/devices/infrastructure/inventory/saved/saved-phones.mjs';
import { iphonePlace } from '../../../../contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { createAirplayReceiver } from '../../../../contexts/devices/infrastructure/ios/airplay/receiver/airplay-receiver.mjs';
import { cableHelper, captureCable, startCableScreen } from '../../../../contexts/devices/infrastructure/ios/cable/cable-screen.mjs';
import { captureWifi } from '../../../../contexts/devices/infrastructure/ios/wifi/wifi-screen.mjs';
import { startScreenStream } from '../../../../contexts/devices/infrastructure/screen/stream/screen-stream.mjs';
import { androidTool } from '../../../../contexts/toolchain/infrastructure/android/android-sdk.mjs';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';

/** Phones shown on the Mirroring tab, with no session. */
export function createPhoneMirroring(core) {
  /** A real iPhone as this computer sees it now: its name and whether it is on the cable. */
  const iphonesNow = async () => (await connectedPhones('ios')).map(phone => ({ ...phone, direct: core.iphones.offered(phone) }));
  const iphoneNow = async id => (await iphonesNow()).find(phone => phone.id === id && phone.state === 'ATTACHED');
  /** The picture of an iPhone (PNG), by the cable or over Wi-Fi, with nothing opened on it. */
  async function iphonePicture(id) {
    const phone = await iphoneNow(id);
    requireCondition(phone, 'DEVICE_UNREACHABLE');
    return phone.connection === 'usb' ? captureCable(phone.name) : captureWifi(id);
  }
  /** One for the sessions and this page: an iPhone that chose this computer is shown in both. */
  const receiver = createAirplayReceiver();
  const expected = createExpectedIphones({ receiver, tell: chosen => core.window.emit('mirror.chosen', chosen) });
  const goneFrom = createWifiPresence({ answers: place => answersAt(place, core.window.lanBridge.connect), network: lanAddress });
  const phoneMirror = createPhoneMirror({
    list: async how => {
      // One platform whose tool fails never hides the phones of the other.
      const looks = await Promise.allSettled([connectedPhones('android', how), iphonesNow()]);
      const failed = looks.filter(look => look.status === 'rejected');
      if (failed.length === looks.length) throw failed[0].reason;
      const [android, ios] = looks.map(look => look.status === 'fulfilled' ? look.value : []);
      // What shows each phone is made ready before the person asks.
      for (const { id, state } of android) if (state === 'ATTACHED') void prepareServer(id, async (args, timeoutMs) => run(await androidTool('adb'), [...onDevice(id), ...args], timeoutMs));
      for (const phone of ios) if (iphoneView(phone) === 'cable') void cableHelper().catch(() => {});
      const wireless = [...android.map(phone => ({ ...phone, place: wifiPlace(phone.id) })), ...ios.map(phone => ({ ...phone, place: iphonePlace(phone.id) }))].filter(phone => phone.state === 'ATTACHED' && phone.connection === 'wifi');
      const gone = await goneFrom(wireless);
      const here = phones => phones.map(phone => gone.has(phone.id) ? { ...phone, state: 'OFFLINE' } : phone);
      return mirroredPhones({ android: here(android), ios: here(ios) });
    },
    saved: createSavedPhones(dataDir),
    reach: async id => reconnectWireless(await androidTool('adb'), id),
    androidStream: (id, emit) => startScreenStream('android', id, emit),
    directStream: (id, emit) => core.iphones.show(id, emit),
    cableStream: (name, emit) => startCableScreen({ name, emit }),
    wifiStream: ({ name }, emit) => showWifiIphone({ name, receiver, emit }),
    post: (deviceId, frame) => core.window.emit('device.screen', { deviceId, ...frame }),
    askWindow: request => core.window.windowTasks.ask('mirror', request),
  });

  /** The phones for the page, with what the person does on an iPhone that has no cable. */
  async function phones(how) {
    const found = await phoneMirror.phones(how);
    expected.see(found.phones);
    const step = await androidTool('adb').then(adb => wirelessStep(adb), () => 'none');
    const computer = computerProblem(found, { network: Boolean(lanAddress()), blocked: step === 'blocked' });
    return { ...found, ...(computer ? { computer } : {}), guide: airplaySteps(receiver.name) };
  }

  return { phoneMirror, phones, expect: expected.expect, receiver, iphoneNow, iphonePicture };
}
