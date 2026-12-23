import { currentLocation } from '../../../contexts/devices/application/device-location.mjs';
import { adbRunner } from '../../../contexts/devices/infrastructure/android/adb-devices.mjs';
import { powerOffEmulator } from '../../../contexts/devices/infrastructure/android/emulator.mjs';

/** What is seen and done on the device of a live session. */
export const deviceControlCommands = core => ({
  'device.stream': async payload => {
    if (payload.deviceId) {
      if (payload.action === 'start') await core.mirror.phoneMirror.start(payload.deviceId, { automator: payload.automator === true }); else core.mirror.phoneMirror.stop(payload.deviceId);
      return { streaming: payload.action === 'start' };
    }
    const live = core.control.liveDevice(payload.sessionId);
    core.screens.stopScreen(payload.sessionId);
    if (payload.action === 'stop') { core.screens.wantedScreens.delete(payload.sessionId); return { streaming: false }; }
    // Reconectar starts the control again at once: the attempt in progress is let go in the background, never waited for.
    if (payload.retry) core.control.startAgain(payload.sessionId);
    await core.screens.beginScreen(payload.sessionId, live);
    return { streaming: true };
  },
  'device.powerOff': async payload => { await powerOffEmulator(core.control.liveDevice(payload.sessionId).device.id); return { sent: true }; },
  // The window only looks: it never starts the iPhone agent, which the agent's own first call does.
  'device.capabilities': async (payload, { by }) => {
    // `retry` starts the control again from nothing (the build the device agent needs is kept), so a stuck or refused control never needs the session to be rerun.
    if (payload.retry) { core.control.assertControllable(payload.sessionId); core.control.startAgain(payload.sessionId); }
    const refused = by === 'agent' && !core.control.mayAct(payload.sessionId);
    let result = !refused && (by === 'agent' || payload.open || payload.retry) ? core.control.controlOf(payload.sessionId, by, { start: Boolean(payload.retry) }).capabilities() : core.control.controls.peek(payload.sessionId)?.capabilities() ?? { state: 'idle' };
    const unlit = ['android', 'ios'].includes(core.sessions.coordinator.get(payload.sessionId)?.platform) && !core.control.engaged.has(payload.sessionId);
    if (refused) result = { ...result, state: 'off', reason: 'A pessoa não deu permissão para o agente tocar e digitar nesta sessão: peça para ligar "Agente pode tocar e digitar". Ver a sessão, os logs, a rede e os prints continua liberado.' };
    else if (unlit && result.state !== 'idle') result = { ...result, state: by === 'agent' ? 'off' : 'idle', reason: 'O controle do aparelho ainda não foi usado nesta sessão: a primeira ação em device_observe ou device_act abre sozinha.' };
    // Whether the device is shown outside the Runner now (and what the window can do about it) costs adb and process reads: only a caller that asks for `window` pays for it.
    const window = payload.window ? await core.sessions.coordinator.deviceWindow(payload.sessionId).catch(() => undefined) : undefined;
    if (window) result = { ...result, window };
    const charge = payload.window && by === 'agent' && result.state === 'ready' ? await core.sessions.battery.of(payload.sessionId) : undefined;
    if (charge) result = { ...result, battery: charge };
    return result;
  },
  'device.agentControl': async payload => {
    const { sessionId, allowed, automator } = payload;
    core.control.assertControllable(sessionId);
    if (allowed !== undefined) core.control.agentChoice.set(sessionId, allowed);
    // The person opens the automator to touch through the Runner; taking the agent's permission away also takes it off the phone.
    if (automator === true && core.sessions.coordinator.get(sessionId).platform === 'ios') { if (core.control.engage(sessionId)) await core.screens.restartIosScreen(sessionId); }
    else if ((automator === false || allowed === false) && core.control.engaged.has(sessionId)) { void core.control.disengage(sessionId); await core.screens.restartIosScreen(sessionId); }
    return core.control.agentControl(sessionId);
  },
  'device.observe': async (payload, { by }) => {
    const { sessionId, screenshot, ...options } = payload;
    const control = core.control.controlOf(sessionId, by, { looks: true });
    return { ...await control.observe(options), ...(screenshot ? { screenshot: await control.screenshot() } : {}) };
  },
  'device.act': async (payload, { by }) => {
    const { sessionId, action, ...args } = payload;
    core.control.assertPersonMayTouch(sessionId, by, action, args);
    const result = await core.control.actingOf(sessionId, by).send(action, args, { by });
    core.screens.screens.get(sessionId)?.wake?.();
    return result;
  },
  'device.flow': async (payload, { by }) => {
    const { sessionId, ...asked } = payload;
    // Asked again at each step: the person may turn the agent's control off, or stop the session, in the middle.
    const result = await core.known.flow(sessionId, { send: (op, args) => core.control.actingOf(sessionId, by).send(op, args, { by }), wait: args => core.control.controlOf(sessionId, by, { looks: true }).wait(args), observe: options => core.control.controlOf(sessionId, by, { looks: true }).observe(options) }, asked);
    core.screens.screens.get(sessionId)?.wake?.();
    return result;
  },
  'device.touch': async (payload, { by }) => {
    const { sessionId, phase, x, y } = payload;
    core.control.assertPersonMayTouch(sessionId, by);
    await core.control.controlOf(sessionId).touch({ phase, x, y });
    core.screens.screens.get(sessionId)?.wake?.();
    return {};
  },
  'device.operate': async (payload, { by }) => {
    const { sessionId, kind, op, ...args } = payload;
    return core.control.actingOf(sessionId, by, false).operate(kind, op, args, { by, confirmed: by === 'person' });
  },
  'device.location': async payload => {
    core.control.assertControllable(payload.sessionId);
    const live = core.sessions.coordinator.get(payload.sessionId);
    return currentLocation({ platform: live?.platform, ...(live?.platform === 'android' && live.device?.id ? { adb: adbRunner(live.device.id) } : {}),
      ...(live?.platform === 'web' ? { evaluate: expression => core.window.webBridge.command(payload.sessionId, 'Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true }, false, true) } : {}) });
  },
  'device.viewport': async (payload, { by }) => {
    const control = core.control.actingOf(payload.sessionId, by, false);
    // "Janela inteira" (and only it) fills the monitor's work area; any other size gives the window back before the page is sized, so "fit" reads the real room.
    if (payload.window) await core.window.webBridge.command(payload.sessionId, 'Runner.window', { mode: payload.window });
    return control.operate('environment', payload.reset ? 'viewport_reset' : 'viewport', { params: payload.params }, { by });
  },
  'device.approve': payload => {
    const approvals = payload.sessionId ? core.control.controls.peek(payload.sessionId) : core.window.actionApprovals;
    if (!approvals) throw Object.assign(new Error(), { code: 'SESSION_NOT_LIVE' });
    return payload.allow ? approvals.grant(payload.id) : approvals.deny(payload.id);
  },
  'device.wait': async (payload, { by }) => { const { sessionId, ...args } = payload; return core.control.controlOf(sessionId, by, { looks: true }).wait(args); },
});
