import { RunnerError, requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { deviceId } from '../../../connection/command/device-command.constants.mjs';
import { iosDeviceFailure } from '../../../connection/failures/device-failures.mjs';
import { localHostnameOf, tunnelAddressOf } from '../../../connection/network/device-network.mjs';
import { LOCKDOWN_PORT } from '../socket/ios-device-socket.constants.mjs';
import { PHYSICAL_IOS_PREFIX, IPHONE_CONNECTION } from './physical-iphone.constants.mjs';
import { devicectl } from './devicectl.mjs';

/** Physical iPhones are told apart from Simulators by id, because both use UUIDs. */
export const isPhysicalIos = id => typeof id === 'string' && id.startsWith(PHYSICAL_IOS_PREFIX);

/** Whether an entry of `devicectl list devices` is a real iPhone. CoreDevice names the reality of every simulator, but leaves it out of a phone it has not connected to since Xcode was updated. */
export const isRealIphone = (/** @type {any} */ device) => device.hardwareProperties?.platform === 'iOS' && (device.hardwareProperties.reality ?? 'physical') === 'physical';

export const coreDeviceId = id => id.slice(PHYSICAL_IOS_PREFIX.length);

/** Whether a paired iPhone can be reached now: CoreDevice names a transport (cable or Wi-Fi) only while the phone answers, and calls an idle tunnel `disconnected` and an unreachable phone `unavailable`. */
export const iphoneReachable = (/** @type {any} */ device) => Boolean(device.connectionProperties?.transportType) && device.connectionProperties?.tunnelState !== 'unavailable';

/** The name each paired iPhone has on the local network, as the last listing said. @type {Map<string, string>} */
const names = new Map();
/** Where an iPhone answers on the Wi-Fi. @param {string} id @returns {import('../../../connection/presence/wifi-presence.mjs').Place | undefined} */
export const iphonePlace = id => { const host = names.get(id); return host ? { host, port: LOCKDOWN_PORT } : undefined; };

/** The paired iPhones, `ATTACHED` while one can be reached (cable or Wi-Fi, even with the tunnel idle), `UNAVAILABLE` when devicectl calls it unreachable and `DISCONNECTED` when no transport is named. A listing that fails is "no iPhone" for the picker, but with `strict` (an iPhone was asked for) it is its own cause: the one devicectl printed, or that the listing failed. */
export async function physicalIosTargets({ strict = false, ctl = devicectl } = {}) {
  const { devices = [] } = (await ctl(['list', 'devices']).catch(error => {
    if (!strict) return null;
    throw error instanceof RunnerError ? error : iosDeviceFailure(error, 'IOS_DEVICES_UNREADABLE');
  })) ?? {};
  const paired = devices.filter(device => isRealIphone(device) && device.connectionProperties?.pairingState === 'paired' && deviceId.test(device.identifier));
  for (const device of paired) { const host = localHostnameOf(device); if (host) names.set(PHYSICAL_IOS_PREFIX + device.identifier, host); }
  return paired.map(device => ({ id: PHYSICAL_IOS_PREFIX + device.identifier, name: device.deviceProperties.name, ...(IPHONE_CONNECTION[device.connectionProperties.transportType] ? { connection: IPHONE_CONNECTION[device.connectionProperties.transportType] } : {}),
      state: iphoneReachable(device) ? 'ATTACHED' : device.connectionProperties.tunnelState === 'unavailable' ? 'UNAVAILABLE' : 'DISCONNECTED', physical: true, ios: iosOf(device), ...(device.deviceProperties.osVersionNumber ? { osVersion: device.deviceProperties.osVersionNumber } : {}) }));
}

/** The hardware UDID of a physical iPhone, which usbmuxd knows it by (CoreDevice names it with its own identifier). */
export async function physicalUdid(device) {
  const { devices = [] } = (await devicectl(['list', 'devices']).catch(() => null)) ?? {};
  return devices.find(item => item.identifier === coreDeviceId(device))?.hardwareProperties?.udid;
}

/** The hardware UDID and CPU architecture of a physical iPhone (the build of its agent is cached by both), and how it can be reached now. */
export async function physicalHardware(device) {
  const { devices = [] } = await devicectl(['list', 'devices']);
  const entry = devices.find(item => item.identifier === coreDeviceId(device));
  const found = entry?.hardwareProperties;
  requireCondition(found, 'DEVICE_UNREACHABLE');
  if (!found.udid) throw new RunnerError('IOS_DEVICE_NOT_TRUSTED');
  return { udid: found.udid, arch: String(found.cpuType?.name ?? 'arm64'), hostname: localHostnameOf(entry), tunnel: tunnelAddressOf(entry), reachable: iphoneReachable(entry), ios: iosOf(entry) };
}

/** The major version of an iPhone's iOS, 0 when devicectl does not say it. */
const iosOf = (/** @type {any} */ device) => Number.parseInt(device.deviceProperties?.osVersionNumber, 10) || 0;

export async function physicalAppProcess(device, appId, ctl = devicectl) {
  const id = coreDeviceId(device);
  const { apps = [] } = await ctl(['device', 'info', 'apps', '--device', id, '--bundle-id', appId]);
  const { runningProcesses = [] } = await ctl(['device', 'info', 'processes', '--device', id]);
  return apps[0]?.url ? runningProcesses.find(process => process.executable?.startsWith(apps[0].url)) : undefined;
}

/** How the phone reaches this Mac now: `wired` (cable) or `localNetwork` (Wi-Fi), as devicectl lists it. */
export async function iphoneTransport(id) {
  const { devices = [] } = await devicectl(['list', 'devices']);
  return devices.find(item => item.identifier === id)?.connectionProperties?.transportType;
}
