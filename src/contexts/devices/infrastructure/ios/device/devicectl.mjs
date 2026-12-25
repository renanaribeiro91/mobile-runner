import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { resolveBinary } from '../../../../../shared/process/execution/resolve-binary.mjs';
import { runIdle } from '../../../../../shared/process/execution/run-idle.mjs';
import { deviceId, run } from '../../connection/device-command.mjs';
import { iosDeviceFailure } from '../../connection/device-failures.mjs';
import { localHostnameOf, tunnelAddressOf } from '../../connection/device-network.mjs';

const PHYSICAL_IOS_PREFIX = 'iphone:';

/** Physical iPhones are told apart from Simulators by id, because both use UUIDs. */
export const isPhysicalIos = id => typeof id === 'string' && id.startsWith(PHYSICAL_IOS_PREFIX);

export const coreDeviceId = id => id.slice(PHYSICAL_IOS_PREFIX.length);

// devicectl's only supported machine-readable output is a JSON file.
export async function devicectl(args, timeout = 30000, { idleMs, signal, onOutput, quiet = true } = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'mr-devicectl-'));
  try {
    const output = path.join(directory, 'result.json');
    const argv = ['devicectl', ...args, ...(quiet ? ['--quiet'] : []), '--json-output', output];
    await (idleMs ? runIdle(await xcrun(), argv, { idleMs, signal, onOutput }) : run(await xcrun(), argv, timeout)).catch(async error => {
      // CoreDevice writes the causal error to the JSON file too; classify from both.
      error.stdout = `${error.stdout ?? ''}${await readFile(output, 'utf8').catch(() => '')}`;
      throw error;
    });
    return JSON.parse(await readFile(output, 'utf8')).result;
  } finally { await rm(directory, { recursive: true, force: true }); }
}

/** Whether a paired iPhone can be reached now: CoreDevice names a transport (cable or Wi-Fi) only while the phone answers, and calls an idle tunnel `disconnected` and an unreachable phone `unavailable`. */
export const iphoneReachable = (/** @type {any} */ device) => Boolean(device.connectionProperties?.transportType) && device.connectionProperties?.tunnelState !== 'unavailable';

/** How a paired iPhone reaches this Mac now, as devicectl reports it; kept apart from the name, which a session keeps after the cable is plugged or pulled. */
const IPHONE_CONNECTION = { wired: 'usb', localNetwork: 'wifi' };

/** The paired iPhones, `ATTACHED` while one can be reached (cable or Wi-Fi, even with the tunnel idle), `UNAVAILABLE` when devicectl calls it unreachable and `DISCONNECTED` when no transport is named. A listing that fails is "no iPhone" for the picker, but with `strict` (an iPhone was asked for) it is its own cause: the one devicectl printed, or that the listing failed. */
export async function physicalIosTargets({ strict = false, ctl = devicectl } = {}) {
  const { devices = [] } = (await ctl(['list', 'devices']).catch(error => {
    if (!strict) return null;
    throw error instanceof RunnerError ? error : iosDeviceFailure(error, 'IOS_DEVICES_UNREADABLE');
  })) ?? {};
  return devices.filter(device => device.hardwareProperties?.platform === 'iOS' && device.hardwareProperties?.reality === 'physical' &&
    device.connectionProperties?.pairingState === 'paired' && deviceId.test(device.identifier))
    .map(device => ({ id: PHYSICAL_IOS_PREFIX + device.identifier, name: device.deviceProperties.name, ...(IPHONE_CONNECTION[device.connectionProperties.transportType] ? { connection: IPHONE_CONNECTION[device.connectionProperties.transportType] } : {}),
      state: iphoneReachable(device) ? 'ATTACHED' : device.connectionProperties.tunnelState === 'unavailable' ? 'UNAVAILABLE' : 'DISCONNECTED', physical: true }));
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
  return { udid: found.udid, arch: String(found.cpuType?.name ?? 'arm64'), hostname: localHostnameOf(entry), tunnel: tunnelAddressOf(entry), reachable: iphoneReachable(entry), ios: Number.parseInt(entry.deviceProperties?.osVersionNumber, 10) || 0 };
}

export async function physicalAppProcess(device, appId, ctl = devicectl) {
  const id = coreDeviceId(device);
  const { apps = [] } = await ctl(['device', 'info', 'apps', '--device', id, '--bundle-id', appId]);
  const { runningProcesses = [] } = await ctl(['device', 'info', 'processes', '--device', id]);
  return apps[0]?.url ? runningProcesses.find(process => process.executable?.startsWith(apps[0].url)) : undefined;
}

export async function xcrun() {
  requireCondition(process.platform === 'darwin', 'TOOLCHAIN_MISSING');
  try { return await resolveBinary('xcrun'); } catch { throw new RunnerError('TOOLCHAIN_MISSING', { tool: 'xcrun' }); }
}

/** How the phone reaches this Mac now: `wired` (cable) or `localNetwork` (Wi-Fi), as devicectl lists it. */
export async function iphoneTransport(id) {
  const { devices = [] } = await devicectl(['list', 'devices']);
  return devices.find(item => item.identifier === id)?.connectionProperties?.transportType;
}
