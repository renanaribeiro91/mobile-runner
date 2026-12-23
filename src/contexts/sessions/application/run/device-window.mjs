import { requireCondition } from '../../../../shared/domain/errors.mjs';
import { isPhysicalIos } from '../../../devices/infrastructure/ios/devicectl.mjs';

/** The session's virtual device outside and inside the Runner. */
export function createDeviceWindow({ devices, sessions }) {
  /**
   * Opens the session's virtual device outside the Runner. A Simulator opens as it is; an emulator restarts with a window (the app is installed again), so that only happens when `restart` says the person agreed.
   */
  async function openDeviceOutside(id, { restart = false } = {}) {
    const entry = sessions.get(id);
    const device = entry?.state?.device;
    requireCondition(device?.id && ['RUNNING', 'APP_READY'].includes(entry.state.state), 'SESSION_NOT_LIVE');
    if (entry.state.platform === 'ios') {
      requireCondition(!isPhysicalIos(device.id), 'DEVICE_OPEN_UNSUPPORTED');
      await devices.openSimulatorWindow(device.id);
      return { opened: true };
    }
    requireCondition(device.id.startsWith('emulator-') && entry.restartEmulator, 'DEVICE_OPEN_UNSUPPORTED');
    // An emulator that already has a window (the person's own, or this one after a restart) has nothing to open.
    if (await devices.emulatorHasWindow(device.id)) return { opened: true, alreadyOpen: true };
    requireCondition(restart, 'DEVICE_RESTART_REQUIRED');
    await restartingEmulator(entry, 'window');
    return { opened: true, restarted: true };
  }

  // Restarting the device and starting the app over both end in one install and launch, so only one runs at a time: a second request of the same kind joins the one in progress, another kind waits its turn.
  function exclusive(entry, kind, work) {
    const running = entry.deviceWork;
    if (running?.kind === kind) return running.done;
    const done = (running ? running.done.catch(() => {}) : Promise.resolve()).then(work).finally(() => { if (entry.deviceWork?.done === done) entry.deviceWork = null; });
    entry.deviceWork = { kind, done };
    return done;
  }

  const restartingEmulator = (entry, mode) => exclusive(entry, 'restart', () => entry.restartEmulator(mode));

  function liveDevice(id) {
    const entry = sessions.get(id);
    const device = entry?.state?.device;
    requireCondition(device?.id && ['RUNNING', 'APP_READY'].includes(entry.state.state), 'SESSION_NOT_LIVE');
    return { entry, device };
  }

  /**
   * Takes the session's virtual device back inside the Runner. The Simulator app quits and the device keeps running; an emulator restarts without a window (the app opens again), so that
   * only happens when `restart` says the person agreed. The session, its screen and its logs go on.
   */
  async function closeDeviceOutside(id, { restart = false } = {}) {
    const { entry, device } = liveDevice(id);
    if (entry.state.platform === 'ios') {
      requireCondition(!isPhysicalIos(device.id), 'DEVICE_OPEN_UNSUPPORTED');
      await devices.closeSimulatorWindow();
      return { closed: true };
    }
    requireCondition(device.id.startsWith('emulator-') && entry.restartEmulator, 'DEVICE_OPEN_UNSUPPORTED');
    if (!(await devices.emulatorHasWindow(device.id))) return { closed: true, alreadyClosed: true };
    requireCondition(restart, 'DEVICE_CLOSE_RESTART_REQUIRED');
    await restartingEmulator(entry, 'headless');
    return { closed: true, restarted: true };
  }

  /** Starts the session's app from nothing on its device (Android, Simulator and iPhone alike): the app and its data go, the session's build is installed again and opens. */
  async function startOver(id) {
    const { entry } = liveDevice(id);
    requireCondition(entry.startOver && entry.state.artifact?.appId, 'OPERATION_UNSUPPORTED');
    const { kept } = await exclusive(entry, 'start-over', () => entry.startOver());
    return { started: true, ...(kept ? { kept } : {}) };
  }

  /** Turns the session's virtual device on again after it was lost (an emulator closed with the X, a Simulator shut down): it boots for the session and the app opens again. */
  async function restartDeviceOfSession(id) {
    const { entry, device } = liveDevice(id);
    const simulator = entry.state.platform === 'ios' && !isPhysicalIos(device.id);
    requireCondition((simulator || device.id.startsWith('emulator-')) && entry.restartEmulator, 'DEVICE_OPEN_UNSUPPORTED');
    // A device the Runner could not ask counts as still on: it never turns on again over a device that may be running.
    const on = simulator ? (await devices.simulatorBooted(device.id)) !== false : await devices.emulatorAttached(device.id);
    if (on) return { restarted: false, running: true };
    await restartingEmulator(entry, 'revive');
    return { restarted: true };
  }

  /** Whether the session's device is shown outside the Runner now, and what the window can do about it: `closeOutside` (Simulator app open, or an emulator with a window), `openOutside`, `restart` (the emulator ended). A physical device has none. */
  async function deviceWindow(id) {
    const { entry, device } = liveDevice(id);
    if (entry.state.platform === 'ios') {
      if (isPhysicalIos(device.id)) return { outside: false, closeOutside: false, openOutside: false, restart: false };
      const booted = (await devices.simulatorBooted(device.id)) !== false;
      const outside = booted && await devices.simulatorWindowOpen();
      return { outside, closeOutside: outside, openOutside: booted && !outside, restart: !booted };
    }
    if (!device.id.startsWith('emulator-') || !entry.restartEmulator) return { outside: false, closeOutside: false, openOutside: false, restart: false };
    const running = await devices.emulatorAttached(device.id);
    const outside = running && await devices.emulatorHasWindow(device.id);
    return { outside, closeOutside: outside, openOutside: running && !outside, restart: !running };
  }

  return { openDeviceOutside, closeDeviceOutside, startOver, restartDeviceOfSession, deviceWindow };
}
