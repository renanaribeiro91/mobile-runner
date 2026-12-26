import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { createIdleDeadline } from '../../../../../shared/process/execution/idle/idle-deadline.mjs';
import { LONG_OPERATION_CEILING_MS } from '../../../../../shared/process/execution/idle/idle-deadline.constants.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { run } from '../../connection/command/device-command.mjs';
import { deviceId } from '../../connection/command/device-command.constants.mjs';
import { avdNameOf } from '../adb/adb-devices.mjs';
import { avdHeadless } from './avd.mjs';
import { adbPhones, onDevice } from '../adb/adb-address.mjs';

/** Two starts of the same virtual device boot it once: the second finds it running. */
const emulatorBoots = new Map();

export async function oneBootPerAvd(name, boot) {
  const previous = emulatorBoots.get(name) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(boot);
  const settled = current.catch(() => {});
  emulatorBoots.set(name, settled);
  try { return await current; } finally { if (emulatorBoots.get(name) === settled) emulatorBoots.delete(name); }
}

/** Whether the emulator's default network is validated (Android probes the internet; Capacitor's Network plugin reports "offline" when it is not). */
export const networkValidated = dump => /NetworkAgentInfo\{network\{\d+\}[\s\S]{0,1500}?Capabilities: [^\n]*\bVALIDATED\b/.test(dump);

/**
 * Behind a VPN or corporate TLS inspection the HTTPS probe fails and the emulator stays "not validated": apps then say the phone is offline.
 * The probe goes over HTTP instead and the network is renewed. Every emulator a session uses gets it (a physical phone is never touched);
 * the answer says whether the emulator ended up online, so the session can say so instead of opening an app that sees no internet.
 */
async function validateEmulatorNetwork(adb, serial) {
  const shell = (...args) => run(adb, ['-s', serial, 'shell', ...args], 15000);
  const online = async () => networkValidated(await shell('dumpsys', 'connectivity'));
  try {
    if (await online()) return true;
    for (const key of ['captive_portal_https_url', 'captive_portal_http_url']) await shell('settings', 'put', 'global', key, 'http://connectivitycheck.gstatic.com/generate_204');
    await shell('svc', 'data', 'disable'); await delay(2000); await shell('svc', 'data', 'enable');
    for (let tries = 0; tries < 10; tries++) { if (await online()) return true; await delay(2000); }
    return false;
  } catch { return undefined; }
}

export const withNetwork = async (adb, target) => (await validateEmulatorNetwork(adb, target.id)) === false ? { ...target, offline: true } : target;

/**
 * The patience of a boot: no total limit, because each step it reaches (emulator started, listed by adb, boot completed, animation over) renews the wait.
 * Only `idleMs` stuck on one step ends it (or the generous total ceiling), and the error says which step.
 */
export function bootPatience(idleMs, ceilingMs = LONG_OPERATION_CEILING_MS) {
  let stage = 'start', expired = false;
  const idle = createIdleDeadline(idleMs, () => { expired = true; }, { ceilingMs, onCeiling: () => { expired = true; } });
  return { progress(next) { if (next !== stage) { stage = next; idle.touch(); } }, expired: () => expired, stage: () => stage, clear: () => idle.clear(), timeout: () => new RunnerError('DEVICE_BOOT_TIMEOUT', { stage }) };
}

export async function waitAndroidBoot(adb, serial, signal, patience) {
  patience.progress('boot');
  while (!patience.expired()) {
    signal?.throwIfAborted();
    const booted = await run(adb, ['-s', serial, 'shell', 'getprop', 'sys.boot_completed'], 5000).catch(() => '');
    if (booted.trim() === '1') {
      // The boot animation is the last step; a device that does not report it is done.
      const animation = await run(adb, ['-s', serial, 'shell', 'getprop', 'init.svc.bootanim'], 5000).catch(() => '');
      if (animation.trim() !== 'running') return;
      patience.progress('animation');
    }
    await delay(2000);
  }
  throw patience.timeout();
}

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

/** Shuts an emulator down. */
export async function powerOffEmulator(device, { adb, exec = run } = {}) {
  requireCondition(deviceId.test(device) && device.startsWith('emulator-'), 'DEVICE_ACTION_UNAVAILABLE');
  await exec(adb ?? await androidTool('adb'), ['-s', device, 'emu', 'kill'], 10000);
}

/** Whether a running emulator already has a window of its own (one the person started, or this one after it was shown). */
export async function emulatorHasWindow(serial) {
  const name = await avdNameOf(await androidTool('adb'), serial);
  return Boolean(name) && !(await avdHeadless(name));
}
