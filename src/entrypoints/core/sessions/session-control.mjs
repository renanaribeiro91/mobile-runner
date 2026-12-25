import { createAgentControl } from '../../../contexts/devices/application/session/agent-control.mjs';
import { createDeviceControl } from '../../../contexts/devices/application/session/device-control.mjs';
import { createControlRegistry } from '../../../contexts/devices/application/session/device-controls.mjs';
import { controlAllowed } from '../../../contexts/devices/domain/control/control-switch.mjs';
import { onDevice } from '../../../contexts/devices/domain/screen/picture-point.mjs';
import { adbRunner } from '../../../contexts/devices/infrastructure/android/adb/adb-devices.mjs';
import { createTouchInjector } from '../../../contexts/devices/infrastructure/android/control/touch-injector.mjs';
import { isPhysicalIos } from '../../../contexts/devices/infrastructure/ios/device/devicectl.mjs';
import { iosKeyRefusal } from '../../../contexts/devices/infrastructure/ios/control/ios-native.mjs';
import { releaseIdleAgents } from '../../../contexts/devices/infrastructure/ios/agent/wda-parking.mjs';
import { getSettings, onSettingsChanged } from '../../../contexts/settings/infrastructure/settings.mjs';
import { androidTool } from '../../../contexts/toolchain/infrastructure/android/android-sdk.mjs';
import { RunnerError, requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { isRunning } from '../../../shared/domain/sessions/session-states.mjs';

/** The control of a live session's device: the switch, what is prepared ahead and who may act. */
export function createSessionControl(core) {
  /** Whether the agent may touch and type in this session: the person's choice there, else the general one. It opens nothing by itself. */
  const mayAct = sessionId => controlAllowed(agentChoice.get(sessionId), agentMayAct);
  /** What is ready before it is asked for: the control in use and the one the agent may use. On an iPhone or Simulator that is the automator, which the agent's permission brings along. */
  function prepareControl(sessionId, platform, device) {
    if (platform === 'ios' && mayAct(sessionId)) engaged.add(sessionId);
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
    core.mirror.phoneMirror.followSwitch();
    const running = core.sessions.coordinator.states().filter(session => session.device?.id && isRunning(session));
    if (agentMayAct) { for (const session of running) prepareControl(session.id, session.platform, session.device.id); return; }
    letGoOf(running.map(session => session.id).filter(sessionId => !core.screens.wantedScreens.has(sessionId)));
  });
  // `engaged` is the device's control in use, apart from the agent's permission (`mayAct`). On the iPhone and the Simulator it is the automator: the agent's permission opens it, and so does the person's own need of it, whatever the permission says; the Android touch server is invisible on the phone, so the person's open screen keeps it ready.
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
  /**
   * What the person does on the screen always reaches the device, whatever the agent's permission: on an iPhone or Simulator the automator opens for it and the touch waits.
   * Returns the action's arguments, measured on the device: the cable's picture may have another size. Only a key the iPhone does not have is refused.
   */
  async function personTouch(sessionId, by, action, args = {}) {
    assertControllable(sessionId);
    const live = core.sessions.coordinator.get(sessionId);
    if (by !== 'person' || live?.platform !== 'ios') return args;
    const refusal = action === 'press' ? iosKeyRefusal(args.key, isPhysicalIos(live.device?.id)) : null;
    if (refusal) throw refusal;
    engage(sessionId);
    const seen = core.screens.screens.get(sessionId)?.pictureSize?.();
    if (!seen || !args.at) return args;
    try { return onDevice(args, seen, (await controls.screenOf(sessionId)()).size); }
    catch (error) { if (error?.details?.pending) throw error; return args; }
  }
  /** The control of the session's device. `looks` is the agent only reading the screen, which needs no permission where reading opens nothing (browser, Android). */
  function controlOf(sessionId, by = 'person', { start = true, looks = false } = {}) {
    assertControllable(sessionId);
    if (by === 'agent') {
      const { platform } = core.sessions.coordinator.get(sessionId);
      if (!mayAct(sessionId) && !(looks && platform !== 'ios')) throw new RunnerError('AGENT_CONTROL_OFF');
      if (start && platform !== 'web' && mayAct(sessionId) && engage(sessionId)) void core.notes.agentNote(sessionId, 'Começou a controlar o aparelho', 'engage');
    }
    return controls.of(sessionId);
  }
  const { engage, disengage, letGoOf } = createAgentControl({ engaged, chosen: sessionId => agentChoice.get(sessionId), release: releasePrepared, idle: sessionId => controls.peek(sessionId)?.idle?.(), drop: async sessionId => { await controls.drop(sessionId, { keepRefs: true }); await releaseIdleAgents(); }, inUse: sessionId => core.sessions.coordinator.get(sessionId)?.platform === 'android' && core.screens.wantedScreens.has(sessionId),
    warm: sessionId => { const live = core.sessions.coordinator.get(sessionId); if (live?.device?.id) warmControl(sessionId, live.platform, live.device.id); } });
  /** The agent's permission on a session, read or changed. Nothing the person does depends on it. */
  async function agentControl(sessionId, allowed) {
    assertControllable(sessionId);
    const { platform, device } = core.sessions.coordinator.get(sessionId);
    if (allowed !== undefined) agentChoice.set(sessionId, allowed);
    if (allowed && device?.id) prepareControl(sessionId, platform, device.id);
    // The person's open screen keeps the control: only the agent stops acting.
    else if (allowed === false && engaged.has(sessionId) && !core.screens.wantedScreens.has(sessionId)) void disengage(sessionId);
    return { allowed: mayAct(sessionId) };
  }
  /** How the control in use is now; undefined while nothing uses it. */
  const controlNow = sessionId => engaged.has(sessionId) ? controls.of(sessionId).capabilities() : undefined;
  /** The picture of the screen, which is only looking: the cable shows an iPhone by itself, else its control takes the picture, which only a call that may open it (`start`) starts. */
  async function printOf(sessionId, { start = true } = {}) {
    const live = core.sessions.coordinator.get(sessionId);
    if (live?.platform === 'ios' && isPhysicalIos(live.device?.id)) {
      const picture = engaged.has(sessionId) ? undefined : await core.mirror.cablePicture(live.device.id);
      if (picture) return picture.toString('base64');
      if (!start && !engaged.has(sessionId)) throw new RunnerError('IPHONE_SCREEN_CLOSED');
      engage(sessionId);
      return controls.of(sessionId).screenshot();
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

  return { mayAct, generalMayAct: () => agentMayAct, engaged, agentChoice, warmControl, injectorOf, androidWantsTouch, wdaOf, controls, releasePrepared, prepareControl, assertControllable, controlOf, printOf, controlNow, engage, agentControl, personTouch, actingOf, liveDevice, startAgain };
}
