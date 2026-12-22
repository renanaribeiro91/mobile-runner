// @ts-check

/**
 * The agent's switch on a session: turning it on prepares the device control at once (a control that already existed too, so it never waits at "Preparando…"); turning it on again changes nothing; turning it off lets go of the device control once nothing is running on it and no open screen of the session is using it (the switch is only the agent's permission, never the person's touch).
 * `chosen` says what the person picked on that session's own switch, which the general switch never overrides.
 * @param {{ engaged: Set<string>, chosen?: (sessionId: string) => boolean | undefined, release: (sessionId: string) => Promise<unknown> | undefined, idle: (sessionId: string) => Promise<unknown> | undefined, drop: (sessionId: string) => Promise<unknown>, warm: (sessionId: string) => void, inUse?: (sessionId: string) => boolean }} deps
 */
export function createAgentControl({ engaged, release, idle, drop, warm, chosen = () => undefined, inUse = () => false }) {
  const control = {
    /** Whether this call is the one that turned it on. @param {string} sessionId */
    engage(sessionId) {
      if (engaged.has(sessionId)) return false;
      engaged.add(sessionId);
      warm(sessionId);
      return true;
    },
    /** @param {string} sessionId */
    async disengage(sessionId) {
      engaged.delete(sessionId);
      await release(sessionId)?.catch(() => {});
      await idle(sessionId);
      if (!engaged.has(sessionId) && !inUse(sessionId)) await drop(sessionId);
    },
    /** The general switch reaches the sessions already open, except where the person chose on the session itself. Returns the ones it changed. @param {boolean} on @param {string[]} open */
    applyToOpen(on, open) {
      const changed = open.filter(sessionId => chosen(sessionId) === undefined && engaged.has(sessionId) !== on);
      for (const sessionId of changed) { if (on) control.engage(sessionId); else void control.disengage(sessionId).catch(() => {}); }
      return changed;
    },
  };
  return control;
}
