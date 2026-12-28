import { showWifiIphone } from '../../../../contexts/devices/application/connection/wifi-iphone.mjs';
import { createPhoneMirror } from '../../../../contexts/devices/application/mirroring/phone-mirror.mjs';
import { iphoneView } from '../../../../contexts/devices/domain/identity/iphone/iphone-view.mjs';
import { mirroredPhones } from '../../../../contexts/devices/domain/mirroring/mirrored-phones.mjs';
import { onDevice, reconnectWireless } from '../../../../contexts/devices/infrastructure/android/adb/adb-address.mjs';
import { prepareServer } from '../../../../contexts/devices/infrastructure/android/server/phone-server.mjs';
import { run } from '../../../../contexts/devices/infrastructure/connection/command/device-command.mjs';
import { connectedPhones } from '../../../../contexts/devices/infrastructure/inventory/list/device-targets.mjs';
import { createAirplayReceiver } from '../../../../contexts/devices/infrastructure/ios/airplay/receiver/airplay-receiver.mjs';
import { cableHelper, captureCable, startCableScreen } from '../../../../contexts/devices/infrastructure/ios/cable/cable-screen.mjs';
import { captureWifi, startWifiScreen, wifiHelper } from '../../../../contexts/devices/infrastructure/ios/wifi/wifi-screen.mjs';
import { startScreenStream } from '../../../../contexts/devices/infrastructure/screen/stream/screen-stream.mjs';
import { androidTool } from '../../../../contexts/toolchain/infrastructure/android/android-sdk.mjs';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';

/** Phones shown on the Mirroring tab, with no session. */
export function createPhoneMirroring(core) {
  /** A real iPhone as this computer sees it now: its name and whether it is on the cable. */
  const iphoneNow = async id => (await connectedPhones('ios')).find(phone => phone.id === id && phone.state === 'ATTACHED');
  /** The picture of an iPhone (PNG), by the cable or over Wi-Fi, with nothing opened on it. */
  async function iphonePicture(id) {
    const phone = await iphoneNow(id);
    requireCondition(phone, 'DEVICE_UNREACHABLE');
    return iphoneView(phone) === 'cable' ? captureCable(phone.name) : captureWifi(id);
  }
  /** One for the sessions and this page: an iPhone that chose this computer is shown in both. */
  const receiver = createAirplayReceiver();
  const phoneMirror = createPhoneMirror({
    list: async how => {
      // One platform whose tool fails never hides the phones of the other.
      const looks = await Promise.allSettled([connectedPhones('android', how), connectedPhones('ios')]);
      const failed = looks.filter(look => look.status === 'rejected');
      if (failed.length === looks.length) throw failed[0].reason;
      const [android, ios] = looks.map(look => look.status === 'fulfilled' ? look.value : []);
      // What shows each phone is made ready before the person asks.
      for (const { id, state } of android) if (state === 'ATTACHED') void prepareServer(id, async (args, timeoutMs) => run(await androidTool('adb'), [...onDevice(id), ...args], timeoutMs));
      for (const phone of ios) void (iphoneView(phone) === 'cable' ? cableHelper : wifiHelper)().catch(() => {});
      return mirroredPhones({ android, ios });
    },
    reach: async id => reconnectWireless(await androidTool('adb'), id),
    androidStream: (id, emit) => startScreenStream('android', id, emit),
    cableStream: (name, emit) => startCableScreen({ name, emit }),
    wifiStream: ({ id, name }, emit) => showWifiIphone({ name, receiver, emit, reserve: send => startWifiScreen({ id, emit: send }) }),
    post: (deviceId, frame) => core.window.emit('device.screen', { deviceId, ...frame }),
    askWindow: request => core.window.windowTasks.ask('mirror', request),
  });

  return { phoneMirror, receiver, iphoneNow, iphonePicture };
}
