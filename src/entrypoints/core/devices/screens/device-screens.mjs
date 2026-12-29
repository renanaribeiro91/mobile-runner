import { setTimeout as delay } from 'node:timers/promises';
import { latestImageFirst } from '../../../../contexts/devices/application/session/control/control-screen.mjs';
import { createDeviceReconnect } from '../../../../contexts/devices/application/connection/device-reconnect.mjs';
import { controlMayOpen, controlReady } from '../../../../contexts/devices/domain/identity/state/device-states.mjs';
import { lostFrame, retryIn } from '../../../../contexts/devices/domain/screen/picture/picture-retries.mjs';
import { startScreenStream } from '../../../../contexts/devices/infrastructure/screen/stream/screen-stream.mjs';
import { isRunning } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { createIosScreenSources } from './ios-screen-sources.mjs';
import { UPGRADE_MS, CONTROL_RETRY_MS, CONTROL_RETRY_MAX_MS } from './device-screens.constants.mjs';

/** The live screens the window shows, one per session. */
export function createDeviceScreens(core) {
  const iphone = createIosScreenSources(core);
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
    let size, painted = false;
    const emit = latestImageFirst(frame => {
      if (!current()) return;
      if (frame.kind === 'end') { comeBack(sessionId, frame); return; }
      if (frame.kind === 'image' || frame.kind === 'video') { painted = true; failures.delete(sessionId); }
      if (frame.guide) painted = false;
      if (frame.kind === 'meta') size = { width: frame.width, height: frame.height };
      core.window.emit('device.screen', { sessionId, ...frame, ...(frame.kind === 'meta' && live.platform === 'ios' ? { interactive: true } : {}) });
    });
    let opened;
    try { opened = await openScreen(sessionId, live, emit); }
    catch (error) { if (current()) comeBack(sessionId, { reason: error?.code, detail: error?.details?.reason }); }
    if (!opened || !current()) { opened?.stream.stop(); emit.stop(); return; }
    const { stream, byControl, mixed } = opened;
    const shown = { wake: () => stream.wake?.(), stop() { stream.stop(); emit.stop(); }, ...(byControl && !mixed ? {} : { pictureSize: () => size }) };
    screens.set(sessionId, shown);
    if (live.platform === 'ios' && !byControl) void upgradeWhenReady(sessionId, live, current, () => mixed && painted);
  }
  /** The picture ended: the last one stays, the window is told it is coming back, and it is opened again until the person closes it. */
  function comeBack(sessionId, ending) {
    const failed = (failures.get(sessionId) ?? 0) + 1;
    stopScreen(sessionId);
    failures.set(sessionId, failed);
    core.window.emit('device.screen', { sessionId, ...lostFrame(failed, ending) });
    const timer = setTimeout(() => {
      if (!wantedScreens.has(sessionId)) return;
      let live;
      try { live = core.control.seenDevice(sessionId); } catch { return; }
      void beginScreen(sessionId, live);
    }, retryIn(failed));
    timer.unref();
    screens.set(sessionId, { stop: () => clearTimeout(timer) });
  }
  /**
   * The Android touch server is invisible on the phone, so the open screen keeps it ready. A Simulator is captured by this
   * computer until its control is ready, and an iPhone is seen as `iphoneView` says (ios-screen-sources.mjs).
   */
  async function openScreen(sessionId, live, emit) {
    const { platform, device } = live;
    if (platform !== 'ios') {
      if (platform === 'android' && isRunning(live)) { try { core.control.controls.of(sessionId); core.control.controls.warm(sessionId); } catch { /* the screen below says what is wrong */ } }
      return { stream: await startScreenStream(platform, device.id, emit) };
    }
    return iphone.open(sessionId, live, emit);
  }
  /** A picture that does not come from the control gives way to it as soon as it is ready, with no one asking, except a live video (`stays`), which is better than the control's; one that failed is tried again meanwhile, less and less often. */
  async function upgradeWhenReady(sessionId, live, current, stays) {
    let retryAt = 0, wait = CONTROL_RETRY_MS;
    while (current()) {
      const control = core.control.controlNow(sessionId);
      if (controlReady(control) && !stays()) { await beginScreen(sessionId, live); return; }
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

  return { wantedScreens, screens, stopScreen, beginScreen, reconnectDevice };
}
