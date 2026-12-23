import { createAgentControl } from '../../contexts/devices/application/agent-control.mjs';
import { createDeviceControl } from '../../contexts/devices/application/device-control.mjs';
import { createControlRegistry } from '../../contexts/devices/application/device-controls.mjs';
import { controlAllowed } from '../../contexts/devices/domain/control-switch.mjs';
import { adbRunner } from '../../contexts/devices/infrastructure/android/adb-devices.mjs';
import { createTouchInjector } from '../../contexts/devices/infrastructure/android/touch-injector.mjs';
import { isPhysicalIos } from '../../contexts/devices/infrastructure/ios/devicectl.mjs';
import { iosKeyRefusal } from '../../contexts/devices/infrastructure/ios/ios-native.mjs';
import { releaseIdleAgents } from '../../contexts/devices/infrastructure/ios/wda-parking.mjs';
import { getSettings, onSettingsChanged } from '../../contexts/settings/infrastructure/settings.mjs';
import { androidTool } from '../../contexts/toolchain/infrastructure/android-sdk.mjs';
import { RunnerError, requireCondition } from '../../shared/domain/errors.mjs';
import { isRunning } from '../../shared/domain/session-states.mjs';

/** The control of a live session's device: the switch, what is prepared ahead and who may act. */
export function createSessionControl(core) {
  /** Whether the agent may touch and type in this session: the person's choice there, else the general one. It opens nothing by itself. */
  const mayAct = sessionId => controlAllowed(agentChoice.get(sessionId), agentMayAct);
  /** What can be ready before it is asked for: the control already in use and Android's, which shows nothing on the phone. The automator of an iPhone or Simulator waits for the first action. */
  function prepareControl(sessionId, platform, device) {
    if (engaged.has(sessionId) || (platform === 'android' && mayAct(sessionId))) warmControl(sessionId, platform, device);
  }
  function warmControl(sessionId, platform, device) {
    // Asked again when the app installs: one that failed while the app built gets its new try now, not when the screen is opened.
    const held = preparedWda.get(sessionId) ?? preparedInjectors.get(sessionId);
    if (held) { void held.warm(); return; }
    if (controls.peek(sessionId)) { controls.warm(sessionId); return; }
    if (platform === 'android') { const injector = androidInjector(device); preparedInjectors.set(sessionId, injector); void injector.warm(); return; }
    if (platform !== 'ios') return;
    const wda = isPhysicalIos(device) ? core.iphoneAgent.physicalWda(sessionId, device) : core.iphoneAgent.simulatorWda(sessionId, device);
    preparedWda.set(sessionId, wda);
    wda.warm();
  }
  // The device control a session starts preparing as soon as its device is known, while the app still builds: the iPhone's WebDriverAgent or the Android touch server. The controller adopts it when it opens.
  const engaged = new Set();
  const agentChoice = new Map();
  let agentMayAct = true;
  void getSettings().then(value => { agentMayAct = value.agentMayAct; }, () => {});
  onSettingsChanged(value => {
    if (value.agentMayAct === agentMayAct) return;
    agentMayAct = value.agentMayAct;
    if (agentMayAct) return;
    const open = core.sessions.coordinator.states().filter(session => session.device?.id && isRunning(session)).map(session => session.id);
    for (const sessionId of letGoOf(open)) void core.screens.restartIosScreen(sessionId).catch(() => {});
  });
  // `engaged` is the device's control in use, apart from the agent's permission (`mayAct`). On the iPhone and the Simulator it is the automator, and nothing of it runs before the first action; the Android touch server is invisible on the phone, so the person's open screen keeps it ready.
  const androidWantsTouch = sessionId => engaged.has(sessionId) || core.screens.wantedScreens.has(sessionId);
  const preparedWda = new Map();
  const preparedInjectors = new Map();
  const wdaOf = (sessionId, create) => { const held = preparedWda.get(sessionId); preparedWda.delete(sessionId); return held ?? create(); };
  const injectorOf = (sessionId, device) => { const held = preparedInjectors.get(sessionId); preparedInjectors.delete(sessionId); return held ?? androidInjector(device); };
  const androidInjector = device => createTouchInjector({ device, adb: () => androidTool('adb'), exec: adbRunner(device) });
  const releasePrepared = sessionId => {
    const held = [preparedWda, preparedInjectors].map(prepared => { const one = prepared.get(sessionId); prepared.delete(sessionId); return one; }).filter(Boolean);
    return held.length ? Promise.all(held.map(one => one.stop())) : undefined;
  };
  // What the agent sees and does on a live session's device; one queue and one set of element refs per session.
  const controls = createControlRegistry({ open: (sessionId, refs) => {
    const live = core.sessions.coordinator.get(sessionId);
    const adapters = live.platform === 'web' ? core.adapters.webAdapters(sessionId)
      : live.platform === 'android' && live.device?.id ? core.adapters.androidAdapters(sessionId, live.device.id, live.artifact?.appId)
      : live.platform === 'ios' && live.device?.id ? (isPhysicalIos(live.device.id) ? core.adapters.physicalIosAdapters(sessionId, live.device.id, live.artifact?.appId) : core.adapters.iosSimulatorAdapters(sessionId, live.device.id, live.artifact?.appId)) : {};
    // A destructive op the agent asks for reaches the person here; only their answer (`device.approve`) lets it run.
    const ask = request => core.window.emit('device.confirmation', { sessionId, ...request, ...(live.device?.name ? { device: live.device.name } : {}) });
    return { close: () => adapters.close?.(), screen: adapters.screen, warm: adapters.warm, control: createDeviceControl({ platform: live.platform, refs, notices: () => core.known.noticesOf(sessionId), log: event => core.notes.activityLog(sessionId, event), ask, ...adapters }) };
  } });
  function assertControllable(sessionId) {
    if (!isRunning(core.sessions.coordinator.get(sessionId))) throw Object.assign(new Error(), { code: 'SESSION_NOT_LIVE' });
  }
  function actingOf(sessionId, by, start = true) {
    try { return controlOf(sessionId, by, { start }); }
    catch (error) {
      if (by === 'agent' && error?.code === 'AGENT_CONTROL_OFF') void core.notes.agentNote(sessionId, 'Não agiu: o agente não tem permissão para tocar e digitar nesta sessão', 'refused', 'warn');
      throw error;
    }
  }
  /** On an iPhone or Simulator the person's touch and typing go through the device automator: with the control off they are refused instead of starting it, and a key the iPhone does not have is refused as missing. */
  function assertPersonMayTouch(sessionId, by, action, args = {}) {
    assertControllable(sessionId);
    const live = core.sessions.coordinator.get(sessionId);
    if (by !== 'person' || live?.platform !== 'ios') return;
    const refusal = action === 'press' ? iosKeyRefusal(args.key, isPhysicalIos(live.device?.id)) : null;
    if (refusal) throw refusal;
    if (!engaged.has(sessionId)) throw new RunnerError('IOS_CONTROL_OFF');
  }
  /** The control of the session's device. `looks` is the agent only reading the screen, which needs no permission where reading opens nothing (browser, Android). */
  function controlOf(sessionId, by = 'person', { start = true, looks = false } = {}) {
    assertControllable(sessionId);
    if (by === 'agent') {
      const { platform } = core.sessions.coordinator.get(sessionId);
      if (!mayAct(sessionId) && !(looks && platform !== 'ios')) throw new RunnerError('AGENT_CONTROL_OFF');
      if (start && platform !== 'web' && mayAct(sessionId) && engage(sessionId)) { void core.notes.agentNote(sessionId, platform === 'ios' ? 'Abriu o automatizador no aparelho' : 'Começou a controlar o aparelho', 'engage'); void core.screens.restartIosScreen(sessionId); }
    }
    return controls.of(sessionId);
  }
  const { engage, disengage, letGoOf } = createAgentControl({ engaged, chosen: sessionId => agentChoice.get(sessionId), release: releasePrepared, idle: sessionId => controls.peek(sessionId)?.idle?.(), drop: async sessionId => { await controls.drop(sessionId, { keepRefs: true }); await releaseIdleAgents(); }, inUse: sessionId => core.sessions.coordinator.get(sessionId)?.platform === 'android' && core.screens.wantedScreens.has(sessionId),
    warm: sessionId => { const live = core.sessions.coordinator.get(sessionId); if (live) warmControl(sessionId, live.platform, live.device?.id); } });
  async function agentControl(sessionId) {
    assertControllable(sessionId);
    const live = core.sessions.coordinator.get(sessionId);
    const inUse = engaged.has(sessionId);
    const caps = inUse ? controls.of(sessionId).capabilities() : undefined;
    if (caps?.state === 'ready' && core.screens.screens.get(sessionId)?.still && core.screens.wantedScreens.has(sessionId)) { core.screens.stopScreen(sessionId); await core.screens.beginScreen(sessionId, live).catch(() => {}); }
    return { allowed: mayAct(sessionId), automator: live.platform === 'ios' && inUse, state: caps?.state ?? 'idle', ...(caps?.code ? { code: caps.code } : {}), ...(caps?.reason ? { reason: caps.reason } : {}), ...(caps?.action ? { action: caps.action } : {}) };
  }
  /** The picture of the screen: an iPhone with the automator closed is seen by the cable; without it the automator takes the picture, which only a call that may open it (`start`) does. */
  async function printOf(sessionId, { start = true } = {}) {
    const live = core.sessions.coordinator.get(sessionId);
    if (live?.platform === 'ios' && isPhysicalIos(live.device?.id) && !engaged.has(sessionId)) {
      const picture = await core.mirror.cablePicture(live.device.id);
      if (picture) return picture.toString('base64');
      if (!start || !mayAct(sessionId)) throw new RunnerError('IPHONE_CONTROL_OFF');
    }
    return controlOf(sessionId, 'agent', { start, looks: true }).screenshot();
  }

  /** The live session whose device is shown: the device comes from it, never from the window. */
  function liveDevice(sessionId) {
    const live = core.sessions.coordinator.get(sessionId);
    requireCondition(live?.device?.id && isRunning(live), 'SESSION_NOT_LIVE');
    return live;
  }
  /** Lets the control go in the background, so the next request opens it from nothing (the build the device agent needs is kept). */
  function startAgain(sessionId) {
    void releasePrepared(sessionId)?.catch(() => {});
    void controls.drop(sessionId);
  }

  return { mayAct, engaged, warmControl, injectorOf, androidWantsTouch, wdaOf, controls, releasePrepared, prepareControl, assertControllable, controlOf, printOf, agentChoice, engage, disengage, agentControl, assertPersonMayTouch, actingOf, liveDevice, startAgain };
}
