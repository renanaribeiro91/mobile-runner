// @ts-check

/**
 * The device control of a session in use: engaging prepares it at once (one that already existed too, so it never waits at "Preparando…") and again changes nothing; disengaging lets go of it once nothing is running on it and no open screen of the session is using it.
 * `chosen` says what the person picked for the agent on that session, which the general choice never overrides.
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
    /** The agent lost its permission everywhere: the sessions already open let go of the control, except where the person chose on the session itself. Returns the ones it changed. @param {string[]} open */
    letGoOf(open) {
      const changed = open.filter(sessionId => chosen(sessionId) === undefined && engaged.has(sessionId));
      for (const sessionId of changed) void control.disengage(sessionId).catch(() => {});
      return changed;
    },
  };
  return control;
}
