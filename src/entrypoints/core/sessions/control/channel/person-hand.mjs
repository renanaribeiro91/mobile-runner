import { createPageHand } from '../../../../../contexts/devices/infrastructure/web/hand/page-hand.mjs';
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { isRunning } from '../../../../../shared/domain/sessions/states/session-states.mjs';
import { HAND_WAIT_MS, HOME_STEPS, HOME_STEP_MS, NO_APP_YET, NO_HAND } from './person-hand.constants.mjs';

/** The person's hand on an iPhone or Simulator: it never opens the automator nor waits for it. A Simulator and an iPhone shown by this computer take the finger from it; the rest is played by the app's own page. */
export function createPersonHand(core) {
  const hands = new Map();
  const sizeOf = sessionId => core.screens.screens.get(sessionId)?.pictureSize?.();
  /** The page of the app: over the route that serves it, which an iPhone always has while it is developed, else over the Web Inspector. */
  async function pageOf(sessionId) {
    const { coordinator } = core.sessions, agent = coordinator.agentOf(sessionId);
    const link = agent?.link() ?? coordinator.pageOf(sessionId) ?? (agent?.listening() ? await agent.want(HAND_WAIT_MS) : undefined);
    if (!link) throw new RunnerError('OPERATION_UNSUPPORTED', { reason: isRunning(coordinator.get(sessionId)) ? NO_HAND : NO_APP_YET });
    return link;
  }
  function pageHand(sessionId) {
    if (!hands.has(sessionId)) hands.set(sessionId, createPageHand({ sizeOf: () => sizeOf(sessionId), command: async (method, params) => (await pageOf(sessionId)).command(method, params) }));
    return hands.get(sessionId);
  }
  /** Where the finger goes straight to the device's screen. */
  function screenOf(sessionId) {
    const session = core.sessions.coordinator.get(sessionId), id = (session?.device ?? session?.readyDevice)?.id, shown = id && [core.simulators, core.iphones].find(screens => screens.canTouch(id));
    return shown && ((...finger) => shown.touch(id, ...finger));
  }
  /** Up from the bottom edge, as on the phone. */
  async function home(sessionId, finger) {
    const { width, height } = sizeOf(sessionId), x = width / 2;
    await finger('down', x, height - 1);
    for (let step = 1; step <= HOME_STEPS; step++) { await new Promise(resolve => setTimeout(resolve, HOME_STEP_MS)); await finger('move', x, height * (1 - 0.6 * step / HOME_STEPS)); }
    await finger('up', x, height * 0.4);
  }

  return {
    /** Gets the page to listen before the first touch, so it does not wait either. */
    warm(sessionId) { const agent = core.sessions.coordinator.agentOf(sessionId); if (agent?.listening() && !agent.link()) void agent.want(HAND_WAIT_MS).catch(() => {}); },
    touch(sessionId, phase, x, y) { const finger = screenOf(sessionId); return finger ? finger(phase, x, y) : pageHand(sessionId).touch(phase, x, y); },
    async act(sessionId, action, args) {
      const finger = screenOf(sessionId);
      if (finger && action === 'press' && args.key === 'home') { await home(sessionId, finger); return { ok: true }; }
      return pageHand(sessionId).act(action, args);
    },
    forget: sessionId => hands.delete(sessionId),
  };
}
