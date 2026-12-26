import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { run } from '../../connection/command/device-command.mjs';
import { adbPhones, onDevice, reconnectWireless } from './adb-address.mjs';

/** Makes the device's own localhost:port reach this machine's port over USB; the returned function removes it. */
export async function reversePort(serial, port) {
  const adb = await androidTool('adb');
  const open = () => run(adb, [...onDevice(serial), 'reverse', `tcp:${port}`, `tcp:${port}`], 10000);
  await open().catch(async () => {
    // The cable may have been pulled: the way is read again before asking for the phone.
    const there = (await adbPhones(adb).catch(() => [])).some(phone => phone.id === serial && phone.attached);
    if (!there) await reconnectWireless(adb, serial);
    await run(adb, [...onDevice(serial), 'wait-for-device'], 30000).catch(() => {});
    await open();
  });
  return () => run(adb, [...onDevice(serial), 'reverse', '--remove', `tcp:${port}`], 10000).catch(() => {});
}

/** The ports of this machine the device reaches now; undefined when it could not be asked. */
export async function reversedPorts(serial, exec = run) {
  const listed = await exec(await androidTool('adb'), [...onDevice(serial), 'reverse', '--list'], 10000).catch(() => undefined);
  return listed === undefined ? undefined : [...listed.matchAll(/\btcp:(\d+)\s+tcp:\d+/g)].map(match => Number(match[1]));
}
