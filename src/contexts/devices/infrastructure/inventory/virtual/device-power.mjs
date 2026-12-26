import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { childRegistry } from '../../../../../shared/process/execution/child/child-registry.mjs';
import { spawn } from '../../../../../shared/process/execution/child/child.mjs';
import { killTree } from '../../../../../shared/process/termination/kill-tree.mjs';
import { runIdle } from '../../../../../shared/process/execution/idle/run-idle.mjs';
import { toolFailure } from '../../../../../shared/process/failures/tool-failure.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { avdNameOf } from '../../android/adb/adb-devices.mjs';
import { parseAdbDevices } from '../../android/adb/android.mjs';
import { avdRunning, clearStaleAvdLock } from '../../android/emulator/avd.mjs';
import { adbDevices } from '../../android/emulator/adb-server.mjs';
import { bootPatience, oneBootPerAvd, waitAndroidBoot } from '../../android/emulator/emulator-boot.mjs';
import { powerOffEmulator } from '../../android/emulator/emulator.mjs';
import { withNetwork } from '../../android/emulator/emulator-network.mjs';
import { run } from '../../connection/command/device-command.mjs';
import { deviceId } from '../../connection/command/device-command.constants.mjs';
import { chooseTarget, listTargets } from '../list/device-targets.mjs';
import { isPhysicalIos } from '../../ios/device/devicectl/physical-iphone.mjs';
import { xcrun } from '../../ios/device/devicectl/devicectl.mjs';

/**
 * Returns an attached device id. Requested AVDs/simulators are booted; without a choice the
 * first attached device wins, else the first bootable one is started. The emulator starts without its
 * own window (the Runner shows its screen). `booted` is true only for a virtual device this call turned on: a device that was already on is never marked, and a boot
 * that fails or is cancelled turns its device off again, so no half-started emulator is left slowing the computer.
 */
export async function ensureTarget(platform, requested, { signal, idleMs = 240000, onRepair, dnsServers = [], list = listTargets, window = false } = {}) {
  const targets = await list(platform, { strict: isPhysicalIos(requested) });
  // A physical device (iPhone or Android phone) is only used when picked: nobody should find an unexpected build on their phone.
  let target = chooseTarget(targets, requested);
  // An Android phone adb lists as unauthorized or offline goes through the check below, which reports the cause (and restarts adb for offline).
  if (platform === 'android' && target?.physical && target.state !== 'ATTACHED') target = undefined;
  if (!target && platform === 'android' && requested && !requested.startsWith('avd:')) {
    const device = (await adbDevices(await androidTool('adb'), onRepair)).find(item => item.id === requested);
    requireCondition(!['unauthorized', 'authorizing', 'connecting'].includes(device?.state), 'DEVICE_NOT_READY');
    requireCondition(device?.state !== 'no permissions', 'DEVICE_NO_PERMISSIONS');
    if (device?.attached) target = { id: device.id, name: device.model ?? device.id, state: 'ATTACHED', physical: !device.id.startsWith('emulator-') };
  }
  requireCondition(target, 'DEVICE_UNREACHABLE');
  requireCondition(target.state !== 'IMAGE_MISSING', 'AVD_IMAGE_MISSING');
  // A physical device is never "booted": it is used while reachable and otherwise reported with its cause and action.
  if (target.physical) { requireCondition(target.state === 'ATTACHED', 'DEVICE_UNREACHABLE'); return target; }
  if (target.state === 'ATTACHED') return platform === 'android' ? withNetwork(await androidTool('adb'), target) : target;
  if (platform === 'ios') {
    const tool = await xcrun();
    let booted = true;
    await run(tool, ['simctl', 'boot', target.id], 120000).catch(error => { if (!/Booted/.test(String(error.stderr))) throw toolFailure('DEVICE_BOOT_FAILED', error, 'Simulador'); booted = false; });
    try {
      // bootstatus prints each step it waits on, so the wait renews with every line and only silence ends it.
      await runIdle(tool, ['simctl', 'bootstatus', target.id, '-b'], { signal, idleMs }).catch(error => { throw error?.idle || error?.ceiling ? new RunnerError('DEVICE_BOOT_TIMEOUT', { stage: 'simulator' }) : error; });
    } catch (error) {
      if (booted) await run(tool, ['simctl', 'shutdown', target.id], 60000).catch(() => {});
      throw error;
    }
    // No Simulator window: the session panel shows and drives the device.
    return { ...target, state: 'ATTACHED', ...(booted ? { booted } : {}) };
  }
  const adb = await androidTool('adb');
  return oneBootPerAvd(target.name, async () => {
    // The list shows an AVD as bootable even while it runs (or while another start of it was booting); booting it twice would fail.
    const attached = parseAdbDevices(await run(adb, ['devices'])).filter(device => device.attached && device.id.startsWith('emulator-'));
    for (const running of attached) {
      const name = await avdNameOf(adb, running.id);
      if (name === target.name) return withNetwork(adb, { id: running.id, name, state: 'ATTACHED' });
    }
    const before = new Set((await adbDevices(adb, onRepair)).map(device => device.id));
    await clearStaleAvdLock(target.name);
    // The emulator must run from the SDK that holds the AVD's image, or it cannot find it.
    const child = spawn(await androidTool('emulator', process.env, target.sdk), ['-avd', target.name, '-no-boot-anim', ...(window ? [] : ['-no-window']), '-no-audio', ...(dnsServers.length ? ['-dns-server', dnsServers.join(',')] : [])],
      { detached: true, stdio: 'ignore', shell: false, env: { ...process.env, ANDROID_SDK_ROOT: target.sdk, ANDROID_HOME: target.sdk } });
    let launchError = false, ours;
    child.once('error', () => { launchError = true; });
    // Recorded while it runs: a Runner that dies before turning it off finds it at its next start and ends it.
    void childRegistry.remember(child.pid);
    child.once('exit', () => { void childRegistry.forget(child.pid); });
    child.unref();
    const patience = bootPatience(idleMs);
    try {
      while (!patience.expired()) {
        signal?.throwIfAborted();
        if (launchError || child.exitCode !== null || child.signalCode !== null) throw new RunnerError('DEVICE_BOOT_FAILED');
        // Another emulator booting at the same time shows up as new too: only the one started from this virtual device is ours.
        let serial;
        for (const device of parseAdbDevices(await run(adb, ['devices'])).filter(item => !before.has(item.id) && item.id.startsWith('emulator-'))) {
          if (await avdNameOf(adb, device.id) === target.name) { serial = device.id; break; }
        }
        if (serial) { ours = serial; patience.progress('listed'); await waitAndroidBoot(adb, serial, signal, patience); return withNetwork(adb, { id: serial, name: target.name, state: 'ATTACHED', booted: true }); }
        await delay(2000);
      }
      throw patience.timeout();
    } catch (error) {
      // The emulator this call started is turned off with the boot: listed by adb, by its own command; not yet, by its process.
      if (ours) await powerOffEmulator(ours, { adb }).catch(() => {}); else if (child.pid) await killTree(child.pid).catch(() => {});
      throw error;
    } finally { patience.clear(); }
  });
}

/** Turns off a virtual device the Runner turned on: an emulator by its serial, a Simulator by its id. A physical device is never touched. */
export async function shutdownTarget(platform, device) {
  requireCondition(deviceId.test(device) && !isPhysicalIos(device), 'DEVICE_ACTION_UNAVAILABLE');
  if (platform === 'ios') await run(await xcrun(), ['simctl', 'shutdown', device], 60000);
  else await powerOffEmulator(device);
}

/**
 * Starts an emulator again from the same virtual device, with its own window or without one. A running emulator is shut down first: the window of an instance started with `-no-window`
 * cannot be shown (a different, headless program), and one with a window cannot lose it. An emulator whose window the person closed is already gone and only starts (`avd` names its virtual device then).
 */
export async function restartEmulator(serial, { avd, window = true, signal, idleMs, onRepair, dnsServers = [], list = listTargets, patienceMs = 60000, pollMs = 500 } = {}) {
  requireCondition(deviceId.test(serial) && serial.startsWith('emulator-'), 'DEVICE_ACTION_UNAVAILABLE');
  const adb = await androidTool('adb');
  const name = (await avdNameOf(adb, serial)) || avd?.replace(/^avd:/, '');
  requireCondition(name && /^[A-Za-z0-9._-]+$/.test(name), 'DEVICE_UNREACHABLE');
  if (parseAdbDevices(await run(adb, ['devices'])).some(device => device.id === serial)) await powerOffEmulator(serial, { adb });
  // The next start is refused while the old emulator still holds the virtual device: wait for adb to lose it and for its lock to go.
  const end = Date.now() + patienceMs;
  const gone = async () => !parseAdbDevices(await run(adb, ['devices'])).some(device => device.id === serial) && !(await avdRunning(name));
  while (!(await gone())) {
    signal?.throwIfAborted();
    requireCondition(Date.now() < end, 'DEVICE_BOOT_TIMEOUT', { stage: 'emulator' });
    await delay(pollMs);
  }
  return ensureTarget('android', `avd:${name}`, { signal, idleMs, onRepair, dnsServers, list, window });
}

export const reopenEmulatorWithWindow = (serial, options) => restartEmulator(serial, { ...options, window: true });
