import { createAgentControl } from '../../../../../contexts/devices/application/session/control/agent-control.mjs';
import { controlAllowed } from '../../../../../contexts/devices/domain/control/permission/control-switch.mjs';
import { controlReady } from '../../../../../contexts/devices/domain/identity/state/device-states.mjs';
import { onDevice } from '../../../../../contexts/devices/domain/screen/picture/picture-point.mjs';
import { isPhysicalIos } from '../../../../../contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { iosKeyRefusal } from '../../../../../contexts/devices/infrastructure/ios/control/native/ios-native.mjs';
import { releaseIdleAgents } from '../../../../../contexts/devices/infrastructure/ios/agent/lifecycle/wda-parking.mjs';
import { getSettings, onSettingsChanged } from '../../../../../contexts/settings/infrastructure/preferences/settings.mjs';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { isRunning } from '../../../../../shared/domain/sessions/states/session-states.mjs';
import { createControlOpenings } from '../choices/control-openings.mjs';
import { createPreparedControls } from '../choices/prepared-controls.mjs';

/** The control of a live session's device: the switch, what is prepared ahead and who may act. */
export function createSessionControl(core) {
  /** Whether the agent may touch and type in this session: the person's choice there, else the general one. It opens nothing by itself. */
  const mayAct = sessionId => controlAllowed(agentChoice.get(sessionId), agentMayAct);
  /** What is ready before it is asked for: the control in use, the one the agent may use and a Simulator's, which this computer opens with nobody's passcode, so the person's first touch never waits. On an iPhone it is the automator, which only the agent's permission brings along. */
  function prepareControl(sessionId, platform, device) {
    if (platform === 'ios' && !isPhysicalIos(device)) core.simulators.warm();
    if (platform === 'ios' && (mayAct(sessionId) || !isPhysicalIos(device))) engaged.add(sessionId);
    if (engaged.has(sessionId) || (platform === 'android' && mayAct(sessionId))) warmControl(sessionId, platform, device);
  }
  const engaged = new Set();
  const agentChoice = new Map();
  let agentMayAct = true;
  void getSettings().then(value => { agentMayAct = value.agentMayAct; }, () => {});
  onSettingsChanged(value => {
    if (value.agentMayAct === agentMayAct) return;
    agentMayAct = value.agentMayAct;
    const running = core.sessions.coordinator.states().filter(session => session.device?.id && isRunning(session));
    if (agentMayAct) { for (const session of running) prepareControl(session.id, session.platform, session.device.id); return; }
    letGoOf(running.map(session => session.id).filter(sessionId => !core.screens.wantedScreens.has(sessionId)));
  });
  // `engaged` is the device's control in use, apart from the agent's permission (`mayAct`). On the iPhone and the Simulator it is the automator: the agent's permission opens it, and so does the person's own need of it, whatever the permission says; the Android touch server is invisible on the phone, so the person's open screen keeps it ready.
  const androidWantsTouch = sessionId => engaged.has(sessionId) || core.screens.wantedScreens.has(sessionId);
  const { warmControl, wdaOf, injectorOf, releasePrepared } = createPreparedControls(core, { controls: () => controls });
  const controls = createControlOpenings(core);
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
  const { engage, disengage, letGoOf } = createAgentControl({ engaged, chosen: sessionId => agentChoice.get(sessionId), release: releasePrepared, idle: sessionId => controls.peek(sessionId)?.idle?.(), drop: async sessionId => { await controls.drop(sessionId, { keepRefs: true }); await releaseIdleAgents(); }, inUse: sessionId => { const live = core.sessions.coordinator.get(sessionId); return core.screens.wantedScreens.has(sessionId) && Boolean(live?.device?.id) && (live.platform === 'android' || !isPhysicalIos(live.device.id)); },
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
  /** The picture of the screen, which is only looking: an iPhone gives it with nothing opened on it, by its control only when that is already open. */
  async function printOf(sessionId, { start = true } = {}) {
    const live = core.sessions.coordinator.get(sessionId);
    if (live?.platform === 'ios' && isPhysicalIos(live.device?.id)) {
      return controlReady(controlNow(sessionId)) ? controls.of(sessionId).screenshot() : (await core.mirror.iphonePicture(live.device.id)).toString('base64');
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

  return { mayAct, engaged, agentChoice, warmControl, injectorOf, androidWantsTouch, wdaOf, controls, releasePrepared, prepareControl, assertControllable, controlOf, printOf, controlNow, engage, agentControl, personTouch, actingOf, liveDevice, startAgain };
}
