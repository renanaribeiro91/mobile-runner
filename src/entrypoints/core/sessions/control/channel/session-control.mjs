import { createAgentControl } from '../../../../../contexts/devices/application/session/control/agent-control.mjs';
import { controlAllowed } from '../../../../../contexts/devices/domain/control/permission/control-switch.mjs';
import { controlReady } from '../../../../../contexts/devices/domain/identity/state/device-states.mjs';
import { onDevice } from '../../../../../contexts/devices/domain/screen/picture/picture-point.mjs';
import { isPhysicalIos } from '../../../../../contexts/devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { iosKeyRefusal } from '../../../../../contexts/devices/infrastructure/ios/control/native/ios-native.mjs';
import { releaseIdleAgents } from '../../../../../contexts/devices/infrastructure/ios/agent/lifecycle/wda-parking.mjs';
import { getSettings, onSettingsChanged } from '../../../../../contexts/settings/infrastructure/preferences/settings.mjs';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { hasEnded, isRunning } from '../../../../../shared/domain/sessions/states/session-states.mjs';
import { createControlOpenings } from '../choices/control-openings.mjs';
import { createPreparedControls } from '../choices/prepared-controls.mjs';
import { createPersonHand } from './person-hand.mjs';

/** The control of a live session's device: the switch, what is prepared ahead and who may act. */
export function createSessionControl(core) {
  /** Whether the agent may touch and type in this session: the person's choice there, else the general one. It opens nothing by itself. */
  const mayAct = sessionId => controlAllowed(agentChoice.get(sessionId), agentMayAct);
  /** What is ready before it is asked for: the control in use and the one the agent may use. On an iPhone or Simulator it is the automator, which only the agent's permission opens. */
  function prepareControl(sessionId, platform, device) {
    if (platform === 'ios' && !isPhysicalIos(device)) core.simulators.warm();
    if (platform === 'ios' && mayAct(sessionId)) engaged.add(sessionId);
    if (engaged.has(sessionId) || (platform === 'android' && mayAct(sessionId))) warmControl(sessionId, platform, device);
  }
  const engaged = new Set();
  const agentChoice = new Map();
  let agentMayAct = false;
  void getSettings().then(value => { agentMayAct = value.agentMayAct; }, () => {});
  onSettingsChanged(value => {
    if (value.agentMayAct === agentMayAct) return;
    agentMayAct = value.agentMayAct;
    const running = core.sessions.coordinator.states().filter(session => session.device?.id && isRunning(session));
    if (agentMayAct) { for (const session of running) prepareControl(session.id, session.platform, session.device.id); return; }
    letGoOf(running.map(session => session.id));
  });
  // `engaged` is the device's control in use, apart from the agent's permission (`mayAct`). On the iPhone and the Simulator it is the automator, which exists for the agent: only its permission opens it. The Android touch server is invisible on the phone, so the person's open screen keeps it ready.
  const androidWantsTouch = sessionId => engaged.has(sessionId) || core.screens.wantedScreens.has(sessionId);
  const { warmControl, wdaOf, injectorOf, releasePrepared } = createPreparedControls(core, { controls: () => controls });
  const controls = createControlOpenings(core);
  function assertControllable(sessionId) {
    if (!isRunning(core.sessions.coordinator.get(sessionId))) throw Object.assign(new Error(), { code: 'SESSION_NOT_LIVE' });
  }
  /** The session whose device the person may touch: the one running, or the one still making its app, whose device is already on the screen. */
  function touchable(sessionId, by) {
    const session = core.sessions.coordinator.get(sessionId);
    if (by === 'person' && !isRunning(session) && session?.readyDevice?.id) return seenDevice(sessionId);
    assertControllable(sessionId);
    return session;
  }
  function actingOf(sessionId, by, start = true) {
    try { return controlOf(sessionId, by, { start }); }
    catch (error) {
      if (by === 'agent' && error?.code === 'AGENT_CONTROL_OFF') void core.notes.agentNote(sessionId, 'Não agiu: o agente não tem permissão para tocar e digitar nesta sessão', 'refused', 'warn');
      throw error;
    }
  }
  const hand = createPersonHand(core);
  /** Whether what the person does goes by their own hand: always on an iPhone or Simulator, except while the agent's permission has the automator already open. */
  const byHand = (sessionId, by) => by === 'person' && core.sessions.coordinator.get(sessionId)?.platform === 'ios' && !(mayAct(sessionId) && controlReady(controlNow(sessionId)));
  /** The arguments of the person's action, measured on the device: the cable's picture may have another size. Only a key the iPhone does not have is refused. */
  async function personTouch(sessionId, by, action, args = {}) {
    const live = touchable(sessionId, by);
    if (by !== 'person' || live?.platform !== 'ios') return args;
    const refusal = action === 'press' ? iosKeyRefusal(args.key, isPhysicalIos(live.device?.id)) : null;
    if (refusal) throw refusal;
    if (byHand(sessionId, by)) return args;
    const seen = core.screens.screens.get(sessionId)?.pictureSize?.();
    if (!seen || !args.at) return args;
    try { return onDevice(args, seen, (await controls.screenOf(sessionId)()).size); }
    catch (error) { if (error?.details?.pending) throw error; return args; }
  }
  /** One finger of the person that follows theirs. The Simulator takes it from this computer, with the automator open or not. */
  async function personFinger(sessionId, by, phase, x, y) {
    const { platform } = touchable(sessionId, by);
    if (by === 'person' && platform === 'ios') await hand.touch(sessionId, phase, x, y);
    else await controlOf(sessionId, by).touch({ phase, x, y });
  }
  /** The control of the session's device. `looks` is the agent only reading the screen, which needs no permission where reading opens nothing (browser, Android). */
  function controlOf(sessionId, by = 'person', { start = true, looks = false } = {}) {
    const { platform } = touchable(sessionId, by);
    if (by === 'agent') {
      if (!mayAct(sessionId) && !(looks && platform !== 'ios')) throw new RunnerError('AGENT_CONTROL_OFF');
      if (start && platform !== 'web' && mayAct(sessionId) && engage(sessionId)) void core.notes.agentNote(sessionId, 'Começou a controlar o aparelho', 'engage');
    }
    return controls.of(sessionId);
  }
  const { engage, disengage, letGoOf } = createAgentControl({ engaged, chosen: sessionId => agentChoice.get(sessionId), release: releasePrepared, idle: sessionId => controls.peek(sessionId)?.idle?.(), drop: async sessionId => { await controls.drop(sessionId, { keepRefs: true }); await releaseIdleAgents(); }, inUse: sessionId => { const live = core.sessions.coordinator.get(sessionId); return core.screens.wantedScreens.has(sessionId) && Boolean(live?.device?.id) && live.platform === 'android'; },
    warm: sessionId => { const live = core.sessions.coordinator.get(sessionId); if (live?.device?.id) warmControl(sessionId, live.platform, live.device.id); } });
  /** The agent's permission on a session, read or changed. Nothing the person does depends on it. */
  async function agentControl(sessionId, allowed) {
    assertControllable(sessionId);
    const { platform, device } = core.sessions.coordinator.get(sessionId);
    if (allowed !== undefined) agentChoice.set(sessionId, allowed);
    if (allowed && device?.id) prepareControl(sessionId, platform, device.id);
    // The automator leaves with the permission; the touch server of an Android stays with the person's open screen (`inUse`).
    else if (allowed === false && engaged.has(sessionId)) void disengage(sessionId);
    return { allowed: mayAct(sessionId) };
  }
  /** How the control in use is now; undefined while nothing uses it. While the app is made the agent has nothing to act on: its control is only prepared, and opens with the app. */
  const controlNow = sessionId => engaged.has(sessionId) && isRunning(core.sessions.coordinator.get(sessionId)) ? controls.of(sessionId).capabilities() : undefined;
  /** Whether a session has its control in use on this device. */
  const opensOn = device => [...engaged].some(sessionId => core.sessions.coordinator.get(sessionId)?.device?.id === device);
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
  /** The device to look at: the live session's, or the one that is already on while the app is made. */
  function seenDevice(sessionId) {
    const session = core.sessions.coordinator.get(sessionId);
    if (session?.device?.id || !session?.readyDevice?.id) return liveDevice(sessionId);
    requireCondition(!hasEnded(session) && session.state !== 'STOPPING', 'SESSION_NOT_LIVE');
    return { ...session, device: session.readyDevice };
  }
  /** Lets the control go in the background, so the next request opens it from nothing (the build the device agent needs is kept). */
  function startAgain(sessionId) {
    void releasePrepared(sessionId)?.catch(() => {});
    void controls.drop(sessionId);
  }

  return { mayAct, engaged, agentChoice, warmControl, injectorOf, androidWantsTouch, wdaOf, controls, releasePrepared, prepareControl, assertControllable, controlOf, printOf, controlNow, opensOn, engage, agentControl, personTouch, personFinger, byHand, hand, actingOf, liveDevice, seenDevice, startAgain };
}
