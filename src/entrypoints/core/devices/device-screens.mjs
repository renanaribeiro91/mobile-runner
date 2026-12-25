import { setTimeout as delay } from 'node:timers/promises';
import { latestImageFirst, startControlScreen } from '../../../contexts/devices/application/session/control-screen.mjs';
import { createDeviceReconnect } from '../../../contexts/devices/application/connection/device-reconnect.mjs';
import { watchIphone } from '../../../contexts/devices/application/connection/iphone-watch.mjs';
import { controlMayOpen, controlReady } from '../../../contexts/devices/domain/identity/device-states.mjs';
import { iphoneView } from '../../../contexts/devices/domain/identity/iphone-view.mjs';
import { lostFrame, pictureCause, retryIn } from '../../../contexts/devices/domain/screen/picture-retries.mjs';
import { isPhysicalIos } from '../../../contexts/devices/infrastructure/ios/device/devicectl.mjs';
import { startCableScreen } from '../../../contexts/devices/infrastructure/ios/cable/cable-screen.mjs';
import { signingTeams } from '../../../contexts/devices/infrastructure/ios/device/signing-team.mjs';
import { startMjpegStream } from '../../../contexts/devices/infrastructure/screen/mjpeg-stream.mjs';
import { captureScreen } from '../../../contexts/devices/infrastructure/screen/screen-capture.mjs';
import { startScreenStream } from '../../../contexts/devices/infrastructure/screen/screen-stream.mjs';
import { startStillScreen } from '../../../contexts/devices/infrastructure/screen/still-screen.mjs';
import { isRunning } from '../../../shared/domain/sessions/session-states.mjs';

const UPGRADE_MS = 1000;
const CONTROL_RETRY_MS = 30 * 1000;
const CONTROL_RETRY_MAX_MS = 5 * 60 * 1000;

/** The live screens the window shows, one per session. */
export function createDeviceScreens(core) {
  // One live screen per session; frames go to the window as events, never through a request/response.
  const screens = new Map();
  /** The opening each session's screen belongs to: what an older one still delivers is dropped. */
  const turns = new Map();
  const failures = new Map();
  const stopScreen = sessionId => { turns.delete(sessionId); screens.get(sessionId)?.stop(); screens.delete(sessionId); };
  /** The sessions whose window asked for the screen and did not close it: they are the ones that start again by themselves when the device comes back. */
  const wantedScreens = new Set();

  /** Shows the device of a session the way it can be seen now, and again by itself whenever the picture ends. */
  async function beginScreen(sessionId, live) {
    stopScreen(sessionId);
    wantedScreens.add(sessionId);
    const turn = {};
    turns.set(sessionId, turn);
    const current = () => turns.get(sessionId) === turn;
    let size;
    const emit = latestImageFirst(frame => {
      if (!current()) return;
      if (frame.kind === 'end') { comeBack(sessionId, frame); return; }
      if (frame.kind === 'image' || frame.kind === 'h264') failures.delete(sessionId);
      if (frame.kind === 'meta') size = { width: frame.width, height: frame.height };
      core.window.emit('device.screen', { sessionId, ...frame, ...(frame.kind === 'meta' && live.platform === 'ios' ? { interactive: !frame.viewOnly } : {}) });
    });
    let opened;
    try { opened = await openScreen(sessionId, live, emit, current); }
    catch (error) { if (current()) comeBack(sessionId, { reason: error?.code, detail: error?.details?.reason }); }
    if (!opened || !current()) { opened?.stream.stop(); emit.stop(); return; }
    const { stream, byControl } = opened;
    const shown = { wake: () => stream.wake?.(), stop() { stream.stop(); emit.stop(); }, ...(byControl ? {} : { pictureSize: () => size }) };
    screens.set(sessionId, shown);
    if (live.platform === 'ios' && !byControl) void upgradeWhenReady(sessionId, live, current);
  }
  /** The picture ended: the last one stays, the window is told it is coming back, and it is opened again until the person closes it. */
  function comeBack(sessionId, ending) {
    const failed = (failures.get(sessionId) ?? 0) + 1;
    stopScreen(sessionId);
    failures.set(sessionId, failed);
    core.window.emit('device.screen', { sessionId, ...lostFrame(failed, ending) });
    const timer = setTimeout(() => {
      const live = core.sessions.coordinator.get(sessionId);
      if (wantedScreens.has(sessionId) && live?.device?.id && isRunning(live)) void beginScreen(sessionId, live);
    }, retryIn(failed));
    timer.unref();
    screens.set(sessionId, { stop: () => clearTimeout(timer) });
  }
  /**
   * The Android touch server is invisible on the phone, so the open screen keeps it ready. A Simulator is captured by this
   * computer until its control is ready, and an iPhone is seen as `iphoneView` says: its control cannot open when nothing signs it or when it has just failed.
   */
  async function openScreen(sessionId, live, emit, current) {
    const { platform, device } = live;
    if (platform !== 'ios') {
      if (platform === 'android') { try { core.control.controls.of(sessionId); core.control.controls.warm(sessionId); } catch { /* the screen below says what is wrong */ } }
      return { stream: await startScreenStream(platform, device.id, emit) };
    }
    core.control.prepareControl(sessionId, platform, device.id);
    const control = core.control.controlNow(sessionId);
    const automator = controlReady(control);
    if (automator) return { stream: startIosScreen(sessionId, emit), byControl: true };
    if (!isPhysicalIos(device.id)) return { stream: startStillScreen({ capture: () => captureScreen('ios', device.id, 'jpeg'), emit }) };
    const [phone, teams] = await Promise.all([core.mirror.iphoneNow(device.id).catch(() => undefined), signingTeams().catch(() => [])]);
    if (iphoneView({ connection: phone?.connection, touch: true, automatorOff: !controlMayOpen(control) || !teams.length }) !== 'automator') return { stream: watchPhone(sessionId, device.id, emit) };
    if (!current()) return undefined;
    core.control.engage(sessionId);
    return { stream: startIosScreen(sessionId, emit, appleScreen(sessionId)), byControl: true };
  }
  const appleScreen = sessionId => send => startStillScreen({ capture: async () => Buffer.from(await mirrorShot(sessionId), 'base64'), emit: send });
  /** The session's iPhone without its control: by the cable, else by Apple's app. */
  const watchPhone = (sessionId, device, emit) => watchIphone({ look: () => core.mirror.iphoneNow(device), cable: (name, send) => startCableScreen({ name, emit: send }),
    mirroring: appleScreen(sessionId), emit, explain: pictureCause, wait: delay });
  /** A picture that does not come from the control gives way to it as soon as it is ready, with no one asking; one that failed is tried again meanwhile, less and less often. */
  async function upgradeWhenReady(sessionId, live, current) {
    let retryAt = 0, wait = CONTROL_RETRY_MS;
    while (current()) {
      const control = core.control.controlNow(sessionId);
      if (controlReady(control)) { await beginScreen(sessionId, live); return; }
      if (control && (controlMayOpen(control) || Date.now() >= retryAt)) {
        core.control.controls.warm(sessionId);
        if (!controlMayOpen(control)) { retryAt = Date.now() + wait; wait = Math.min(wait * 2, CONTROL_RETRY_MAX_MS); }
      }
      await delay(UPGRADE_MS, undefined, { ref: false });
    }
  }
  /** The device answers again after being lost: its control starts from nothing (the build it needs is kept), the window's screen restarts without a click and the window is told with `device.reconnected`. */
  const reconnectDevice = createDeviceReconnect({ live: sessionId => core.sessions.coordinator.get(sessionId), stopScreen, releasePrepared: core.control.releasePrepared, drop: sessionId => core.control.controls.drop(sessionId, { keepRefs: true }), prepare: core.control.prepareControl,
    wantsScreen: sessionId => wantedScreens.has(sessionId), beginScreen, notify: sessionId => { if (core.control.engaged.has(sessionId)) void core.notes.agentNote(sessionId, 'Reconectou ao aparelho', 'reconnect'); core.window.emit('device.reconnected', { sessionId }); } });
  const mirrorShot = sessionId => core.mirror.mirroringShot(core.adapters.mirrorOf(sessionId), 'Para ver o iPhone aqui pelo Wi-Fi', 'Ou conecte o cabo: a tela aparece sozinha. O app continua funcionando no iPhone.');
  /** iPhone and Simulator screen: waits while WebDriverAgent is still being built or opened (saying so), then streams; a real failure or the deadline ends it with its cause. */
  const startIosScreen = (sessionId, emit, other) => startControlScreen({ other, source: () => core.control.controls.screenOf(sessionId)(), stream: startMjpegStream, emit, wait: delay });

  return { wantedScreens, screens, stopScreen, beginScreen, reconnectDevice };
}
