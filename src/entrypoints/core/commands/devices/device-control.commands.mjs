import { currentLocation } from '../../../../contexts/devices/application/connection/device-location.mjs';
import { adbRunner } from '../../../../contexts/devices/infrastructure/android/adb/adb-devices.mjs';
import { powerOffEmulator } from '../../../../contexts/devices/infrastructure/android/emulator/emulator.mjs';

/** What is seen and done on the device of a live session. */
export const deviceControlCommands = core => ({
  'device.stream': async payload => {
    if (payload.deviceId) {
      if (payload.action === 'start') await core.mirror.phoneMirror.start(payload.deviceId); else core.mirror.phoneMirror.stop(payload.deviceId);
      return { streaming: payload.action === 'start' };
    }
    if (payload.action === 'stop') { core.screens.stopScreen(payload.sessionId); core.screens.wantedScreens.delete(payload.sessionId); return { streaming: false }; }
    const live = core.control.seenDevice(payload.sessionId);
    core.screens.stopScreen(payload.sessionId);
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
    const { platform, device } = core.sessions.coordinator.get(payload.sessionId) ?? {};
    // An iPhone or Simulator still waiting for its app is touched by the person's hand alone: there is no control to open yet.
    const early = platform === 'ios' && !device?.id && by === 'person' && !payload.retry;
    let result = !refused && !early && (by === 'agent' || payload.open || payload.retry) ? core.control.controlOf(payload.sessionId, by, { start: Boolean(payload.retry) }).capabilities() : core.control.controls.peek(payload.sessionId)?.capabilities() ?? { platform, state: 'idle' };
    const unlit = ['android', 'ios'].includes(platform) && !core.control.engaged.has(payload.sessionId);
    if (refused) result = { ...result, state: 'off', reason: 'A pessoa não deu permissão para o agente tocar e digitar nesta sessão: peça para ligar "Agente pode tocar e digitar". Ver a sessão, os logs, a rede e os prints continua liberado.' };
    else if (unlit && result.state !== 'idle') result = { ...result, state: by === 'agent' ? 'off' : 'idle', reason: 'O controle do aparelho ainda não foi usado nesta sessão: a primeira ação em device_observe ou device_act abre sozinha.' };
    if (payload.open && by === 'person') core.control.hand.warm(payload.sessionId);
    if (core.control.byHand(payload.sessionId, by)) result = { ...result, liveTouch: true };
    // Whether the device is shown outside the Runner now (and what the window can do about it) costs adb and process reads: only a caller that asks for `window` pays for it.
    const window = payload.window ? await core.sessions.coordinator.deviceWindow(payload.sessionId).catch(() => undefined) : undefined;
    if (window) result = { ...result, window };
    const charge = payload.window && by === 'agent' && result.state === 'ready' ? await core.sessions.battery.of(payload.sessionId) : undefined;
    if (charge) result = { ...result, battery: charge };
    return result;
  },
  'device.agentControl': ({ sessionId, allowed }) => core.control.agentControl(sessionId, allowed),
  'device.observe': async (payload, { by }) => {
    const { sessionId, screenshot, ...options } = payload;
    const control = core.control.controlOf(sessionId, by, { looks: true });
    return { ...await control.observe(options), ...(screenshot ? { screenshot: await control.screenshot() } : {}) };
  },
  'device.act': async (payload, { by }) => {
    const { sessionId, action, ...args } = payload;
    const placed = await core.control.personTouch(sessionId, by, action, args);
    const result = core.control.byHand(sessionId, by) ? await core.control.hand.act(sessionId, action, placed) : await core.control.actingOf(sessionId, by).send(action, placed, { by });
    core.screens.screens.get(sessionId)?.wake?.();
    return result;
  },
  'device.flow': async (payload, { by }) => {
    const { sessionId, check, ...asked } = payload;
    // Asked again at each step: the person may turn the agent's control off, or stop the session, in the middle.
    const steps = () => core.known.flow(sessionId, { send: (op, args) => core.control.actingOf(sessionId, by).send(op, args, { by }), wait: args => core.control.controlOf(sessionId, by, { looks: true }).wait(args), observe: options => core.control.controlOf(sessionId, by, { looks: true }).observe(options) }, asked);
    // A check that broke is on the report too: an approval of the same step from before would stand for it.
    const { result, problems } = await core.logs.during(sessionId, steps).catch(async error => { if (check) await core.checks.add(sessionId, { name: check, expected: '', got: `Não deu para conferir (${error?.code ?? 'STEP_FAILED'})` }); throw error; });
    core.screens.screens.get(sessionId)?.wake?.();
    const { esperava: _expected, ...shown } = result, done = { ...shown, problemas: problems };
    return check ? { ...done, conferencia: await core.checks.judge(sessionId, check, result, problems.failed) } : done;
  },
  'device.touch': async (payload, { by }) => {
    const { sessionId, phase, x, y } = payload;
    await core.control.personFinger(sessionId, by, phase, x, y);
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
