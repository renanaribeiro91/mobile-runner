import { setTimeout as delay } from 'node:timers/promises';
import { run } from '../../connection/command/device-command.mjs';
import { adbPhones, onDevice } from '../adb/adb-address.mjs';

/** Whether an online device holds `adb reverse` routes: a restart of the adb server would drop them for the sessions using them. */
async function holdsReverseRoutes(adb, devices) {
  for (const device of devices.filter(item => item.attached)) {
    if ((await run(adb, [...onDevice(device.id), 'reverse', '--list'], 5000).catch(() => '')).trim()) return true;
  }
  return false;
}

/** `adb devices`, with one adb server restart when it lists an offline device (a stale server is the usual cause); with reverse routes in use it only waits for the device to come back. */
export async function adbDevices(adb, onRepair) {
  let devices = await adbPhones(adb);
  if (!devices.some(device => device.state === 'offline')) return devices;
  if (await holdsReverseRoutes(adb, devices)) {
    for (let attempt = 0; attempt < 3 && devices.some(device => device.state === 'offline'); attempt++) {
      await delay(2000);
      devices = await adbPhones(adb);
    }
    return devices;
  }
  await run(adb, ['kill-server']).catch(() => {});
  await run(adb, ['start-server'], 30000);
  onRepair?.('adb reiniciado para reconectar aparelhos offline');
  return adbPhones(adb);
}
