import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { avdNameOf } from '../../android/adb/adb-devices.mjs';
import { run } from '../../connection/command/device-command.mjs';
import { deviceId } from '../../connection/command/device-command.constants.mjs';
import { coreDeviceId, isPhysicalIos, physicalUdid } from '../../ios/device/devicectl/physical-iphone.mjs';
import { devicectl, xcrun } from '../../ios/device/devicectl/devicectl.mjs';
import { onDevice } from '../../android/adb/adb-address.mjs';
import { simulatorSystem } from '../list/device-targets.mjs';
import { versionPattern } from './device-identity.constants.mjs';

/** What names a device the same before and after it is turned on: an emulator is its virtual device (`avd:name`) whether it is off (`avd:name`) or running (`emulator-5554`); every other device keeps its id. */
export async function deviceIdentity(platform, id) {
  if (platform !== 'android' || !id.startsWith('emulator-') || !deviceId.test(id)) return id;
  const name = await avdNameOf(await androidTool('adb'), id);
  return name ? `avd:${name}` : id;
}

export const androidVersionLabel = output => { const version = String(output).trim(); return versionPattern.test(version) ? `Android ${version}` : undefined; };
export const iosVersionLabel = version => versionPattern.test(version ?? '') ? `iOS ${version}` : undefined;

/** iOS version of a simulator, read from the runtime id it is listed under (`...SimRuntime.iOS-26-5`). */
export function simulatorVersionLabel(listing, udid) {
  const runtime = Object.entries(listing?.devices ?? {}).find(([, devices]) => devices.some(item => item.udid === udid))?.[0];
  return iosVersionLabel(simulatorSystem(runtime));
}

/** The OS name and version of the chosen device, or undefined when the system does not say. */
export async function osVersion(platform, device) {
  try {
    if (platform === 'android') return androidVersionLabel(await run(await androidTool('adb'), [...onDevice(device), 'shell', 'getprop', 'ro.build.version.release'], 10000));
    if (isPhysicalIos(device)) {
      const { devices = [] } = await devicectl(['list', 'devices']);
      return iosVersionLabel(devices.find(item => item.identifier === coreDeviceId(device))?.deviceProperties?.osVersionNumber);
    }
    return simulatorVersionLabel(JSON.parse(await run(await xcrun(), ['simctl', 'list', 'devices', 'available', '--json'])), device);
  } catch { return undefined; }
}

/** What an install needs to know about the device, as the device reports it; a fact it does not give is left out. */
export async function deviceFacts(platform, device) {
  const facts = { platform, physical: isPhysicalIos(device) };
  try {
    if (platform === 'android') {
      const adb = await androidTool('adb');
      const [abis, sdk] = await Promise.all([run(adb, [...onDevice(device), 'shell', 'getprop', 'ro.product.cpu.abilist'], 10000), run(adb, [...onDevice(device), 'shell', 'getprop', 'ro.build.version.sdk'], 10000)]);
      return { ...facts, abis: abis.trim().split(',').filter(Boolean), sdk: Number(sdk.trim()) || null };
    }
    const label = await osVersion(platform, device);
    return { ...facts, osVersion: label?.replace(/^\D+/, '') || null, ...(facts.physical ? { udid: await physicalUdid(device) ?? null } : {}) };
  } catch { return facts; }
}
