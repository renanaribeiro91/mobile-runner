import { existsSync } from 'node:fs';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { androidSdks, androidTool, hostAvdArchitecture } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { isCreatedAvd } from '../../../domain/identity/virtual/android-models.mjs';
import { automaticDevice } from '../../../domain/identity/virtual/automatic-device.mjs';
import { probeXcode } from '../../../../toolchain/infrastructure/apple/xcode.mjs';
import { XCODE_PROBLEMS } from '../../../../toolchain/infrastructure/apple/xcode.constants.mjs';
import { isCreatedSimulator } from '../../../domain/identity/virtual/simulator-models.mjs';
import { adbPhones, reconnectWireless } from '../../android/adb/adb-address.mjs';
import { findWireless } from '../../android/wireless/adb-wireless.mjs';
import { ANSWER_MS } from '../../android/wireless/adb-wireless.constants.mjs';
import { androidAdbTargets, cachedProfiles, profileCache } from '../../android/adb/adb-devices.mjs';
import { avdImageSdk, compatibleAvd } from '../../android/emulator/avd.mjs';
import { run } from '../../connection/command/device-command.mjs';
import { iosDeviceFailure } from '../../connection/failures/device-failures.mjs';
import { physicalIosTargets } from '../../ios/device/devicectl/physical-iphone.mjs';
import { xcrun } from '../../ios/device/devicectl/devicectl.mjs';

/** The iOS of a simulator, from the runtime it is listed under (`...SimRuntime.iOS-26-5`). */
export const simulatorSystem = runtime => /iOS-(\d+(?:-\d+){0,2})$/.exec(runtime ?? '')?.[1].replace(/-/g, '.');

/** The target a person or an agent means: the exact id, or else the device by its name ("mobile-runner-36", "iPhone 16"), ignoring case. A name several devices share picks the running one, and stays undefined when that does not settle it. */
export function findTarget(targets, requested) {
  if (!requested) return undefined;
  const exact = targets.find(item => item.id === requested);
  if (exact) return exact;
  const wanted = requested.toLowerCase();
  const named = targets.filter(item => item.name.toLowerCase() === wanted);
  const candidates = named.length ? named : targets.filter(item => item.name.toLowerCase().startsWith(`${wanted} (`));
  if (candidates.length <= 1) return candidates[0];
  const running = candidates.filter(item => item.state === 'ATTACHED');
  return running.length === 1 ? running[0] : undefined;
}

/** The phones of a platform as this computer sees them now, without looking for virtual devices: none when the platform's tools are missing or it does not exist here. With `look`, the Wi-Fi is searched before the answer. @param {string} platform @param {{ look?: boolean }} [how] */
export async function connectedPhones(platform, { look = false } = {}) {
  if (platform === 'ios') return process.platform === 'darwin' ? physicalIosTargets() : [];
  const adb = await androidTool('adb').catch(() => null);
  if (!adb) return [];
  const looking = findWireless(adb, { again: look });
  if (look) await Promise.race([looking, delay(ANSWER_MS, undefined, { ref: false })]);
  return androidAdbTargets(await adbPhones(adb)).filter(device => device.physical);
}

/** Whether a phone answers this computer now, by cable or Wi-Fi; an Android reached by address is asked for again, because adb never does it. */
export async function devicePresent(platform, id) {
  if (findTarget(await connectedPhones(platform), id)?.state === 'ATTACHED') return true;
  return platform === 'android' && reconnectWireless(await androidTool('adb'), id);
}

/** Why Apple's tools did not list the simulators: nearly always Xcode itself (absent, not selected, or its terms pending after a new version). */
export async function simulatorsUnread(error, probe = probeXcode) {
  const xcode = await probe();
  return xcode.ok ? iosDeviceFailure(error, 'IOS_DEVICES_UNREADABLE') : new RunnerError(XCODE_PROBLEMS[xcode.reason]);
}

/** Running devices plus bootable virtual ones, so the user can pick before building. */
export async function listTargets(platform, { strict = false } = {}) {
  if (platform === 'android') {
    const adb = await androidTool('adb');
    void findWireless(adb);
    const found = androidAdbTargets(await adbPhones(adb));
    for (const serial of profileCache.keys()) if (!found.some(device => device.id === serial)) profileCache.delete(serial);
    const attached = await Promise.all(found.map(async device => {
      if (device.state !== 'ATTACHED') return device;
      const profiles = await cachedProfiles(adb, device.id);
      return { ...device, ...(profiles.length ? { profiles } : {}) };
    }));
    const architecture = await hostAvdArchitecture();
    const sdks = androidSdks();
    const emulatorSdk = sdks.find(sdk => existsSync(path.join(sdk, 'emulator')));
    const names = (await run(await androidTool('emulator', process.env, emulatorSdk), ['-list-avds']).catch(() => '')).split('\n').map(line => line.trim())
      .filter(name => /^[A-Za-z0-9._-]+$/.test(name));
    const avds = (await Promise.all(names.map(async name => {
      if (!(await compatibleAvd(name, architecture))) return null;
      const sdk = await avdImageSdk(name, sdks);
      return { id: `avd:${name}`, name, state: sdk ? 'BOOTABLE' : 'IMAGE_MISSING', ...(sdk ? { sdk } : {}), ...(isCreatedAvd(name) ? { created: true } : {}) };
    }))).filter(Boolean);
    return [...attached, ...avds];
  }
  requireCondition(platform === 'ios', 'UNSUPPORTED_PROFILE');
  const parsed = await xcrun().then(binary => run(binary, ['simctl', 'list', 'devices', 'available', '--json'])).then(JSON.parse).catch(async error => { throw await simulatorsUnread(error); });
  const physical = await physicalIosTargets({ strict });
  return [...physical, ...Object.entries(parsed.devices ?? {}).filter(([runtime]) => /iOS/.test(runtime)).flatMap(([runtime, devices]) => devices
    .filter(device => device.isAvailable !== false && /^[A-F0-9-]{36}$/i.test(device.udid))
    .map(device => ({ id: device.udid, name: `${device.name} (${runtime.split('.').pop().replace('-', ' ').replace(/-/g, '.')})`, state: device.state === 'Booted' ? 'ATTACHED' : 'BOOTABLE', ...(simulatorSystem(runtime) ? { osVersion: simulatorSystem(runtime) } : {}), ...(isCreatedSimulator(device.name) ? { created: true } : {}) })))
    .sort((a, b) => (a.state === 'ATTACHED' ? -1 : 0) - (b.state === 'ATTACHED' ? -1 : 0))];
}

/** The device an install goes to: the one asked for or, with no choice, the automatic one. */
export const chooseTarget = (targets, requested) => requested ? findTarget(targets, requested) : automaticDevice(targets);
