import { setTimeout as delay } from 'node:timers/promises';
import { latestImageFirst, startControlScreen } from '../../contexts/devices/application/control-screen.mjs';
import { createDeviceReconnect } from '../../contexts/devices/application/device-reconnect.mjs';
import { watchIphone } from '../../contexts/devices/application/iphone-watch.mjs';
import { isPhysicalIos } from '../../contexts/devices/infrastructure/ios/devicectl.mjs';
import { startCableScreen } from '../../contexts/devices/infrastructure/ios/cable-screen.mjs';
import { signingTeams } from '../../contexts/devices/infrastructure/ios/signing-team.mjs';
import { startMjpegStream } from '../../contexts/devices/infrastructure/mjpeg-stream.mjs';
import { captureScreen } from '../../contexts/devices/infrastructure/screen-capture.mjs';
import { startScreenStream } from '../../contexts/devices/infrastructure/screen-stream.mjs';
import { startStillScreen } from '../../contexts/devices/infrastructure/still-screen.mjs';
import { errorMessages } from '../../shared/domain/error-messages.mjs';

/** The live screens the window shows, one per session. */
export function createDeviceScreens(core) {
  // One live screen per session; frames go to the window as events, never through a request/response.
  const screens = new Map();
  const stopScreen = sessionId => { screens.get(sessionId)?.stop(); screens.delete(sessionId); };
  /** The sessions whose window asked for the screen and did not close it: they are the ones that start again by themselves when the device comes back. */
  const wantedScreens = new Set();
  async function beginScreen(sessionId, live) {
    wantedScreens.add(sessionId);
    const emit = latestImageFirst(frame => {
      if (frame.kind === 'end') screens.delete(sessionId);
      core.window.emit('device.screen', { sessionId, ...frame });
    });
    const on = core.control.engaged.has(sessionId);
    // The Android touch server is invisible on the phone, so the open screen keeps it ready whatever the switch says; on iOS the control runs only with the switch on.
    if (live.platform === 'android') { try { core.control.controls.of(sessionId); core.control.controls.warm(sessionId); } catch { /* the screen below says what is wrong */ } }
    const physical = live.platform === 'ios' && isPhysicalIos(live.device.id);
    const ready = live.platform === 'ios' && on && core.control.controls.peek(sessionId)?.capabilities().state === 'ready';
    // A physical iPhone whose control is on and can be signed is shown by it, and by the cable while it opens: Apple's app would lock the phone. Without a team Apple's app is the way.
    const viaControl = ready || (physical && on && (await signingTeams().catch(() => [])).length > 0);
    /** @type {{ stop: () => void, wake?: () => void }} */
    let stream = { stop() {} };
    const seen = physical && (!on || (viaControl && !ready && (await core.mirror.iphoneNow(live.device.id).catch(() => undefined))?.connection === 'usb'));
    if (seen) stream = watchPhone(sessionId, live.device.id, emit);
    else if (live.platform !== 'ios') stream = await startScreenStream(live.platform, live.device.id, emit);
    else if (viaControl && !ready) { emit({ kind: 'wait', text: 'o controle do iPhone (na primeira vez neste Mac pode levar alguns minutos)' }); stream = startIosScreen(sessionId, emit); }
    else stream = viaControl ? startIosScreen(sessionId, emit) : startStillScreen({ capture: () => stillOf(sessionId, live.device.id), emit, interactive: on });
    const shown = { still: live.platform === 'ios' && (seen || !viaControl), wake: () => stream.wake?.(), stop() { stream.stop(); emit.stop(); } };
    screens.set(sessionId, shown);
    if (shown.still && on) void upgradeWhenReady(sessionId, live, shown);
  }
  /** The session's iPhone with nothing of the Runner open on it. */
  const watchPhone = (sessionId, device, emit) => watchIphone({ look: () => core.mirror.iphoneNow(device), cable: (name, send) => startCableScreen({ name, emit: send }),
    mirroring: send => startStillScreen({ capture: () => stillOf(sessionId, device), emit: send, interactive: false }), emit,
    explain: (reason, detail) => `${errorMessages[reason] ?? errorMessages.SCREEN_STREAM_FAILED}${detail ? ` Motivo: ${detail}.` : ''}`, wait: delay });
  /** The switch changed on an iPhone or Simulator whose screen is open: the screen starts again the way the new state shows it. */
  async function restartIosScreen(sessionId) {
    const live = core.sessions.coordinator.get(sessionId);
    if (live?.platform !== 'ios' || !wantedScreens.has(sessionId)) return;
    stopScreen(sessionId);
    await beginScreen(sessionId, live).catch(() => {});
  }
  /** The picture an iPhone shows while its control prepares is replaced by the control's own stream as soon as it is ready, with no one asking. */
  async function upgradeWhenReady(sessionId, live, shown) {
    for (let waited = 0; waited < 15 * 60 * 1000 && screens.get(sessionId) === shown && wantedScreens.has(sessionId); waited += 1000) {
      const state = core.control.controls.peek(sessionId)?.capabilities().state;
      if (state === 'ready') { stopScreen(sessionId); await beginScreen(sessionId, live).catch(() => {}); return; }
      if (state && state !== 'idle' && state !== 'preparing') return;
      await delay(1000);
    }
  }
  /** The device answers again after being lost: its control starts from nothing (the build it needs is kept), the window's screen restarts without a click and the window is told with `device.reconnected`. */
  const reconnectDevice = createDeviceReconnect({ live: sessionId => core.sessions.coordinator.get(sessionId), stopScreen, releasePrepared: core.control.releasePrepared, drop: sessionId => core.control.controls.drop(sessionId, { keepRefs: true }), prepare: core.control.prepareControl,
    wantsScreen: sessionId => wantedScreens.has(sessionId), beginScreen, notify: sessionId => { if (core.control.engaged.has(sessionId)) void core.notes.agentNote(sessionId, 'Reconectou ao aparelho', 'reconnect'); core.window.emit('device.reconnected', { sessionId }); } });
  async function stillOf(sessionId, device) {
    if (!isPhysicalIos(device)) return captureScreen('ios', device, 'jpeg');
    return Buffer.from(await mirrorShot(sessionId), 'base64');
  }
  const mirrorShot = sessionId => core.mirror.mirroringShot(core.adapters.mirrorOf(sessionId), 'Para ver o iPhone aqui pelo Wi-Fi', 'Ou conecte o cabo: a tela aparece sozinha. O app continua funcionando no iPhone.');
  /** iPhone and Simulator screen: waits while WebDriverAgent is still being built or opened (saying so), then streams; a real failure or the deadline ends it with its cause. */
  const startIosScreen = (sessionId, emit) => startControlScreen({ source: () => core.control.controls.screenOf(sessionId)(), stream: startMjpegStream, emit, wait: delay });

  return { restartIosScreen, wantedScreens, screens, stopScreen, beginScreen, reconnectDevice };
}
