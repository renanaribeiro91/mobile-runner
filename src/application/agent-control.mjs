// @ts-check

/**
 * The agent's switch on a session: turning it on prepares the device control at once (a control that already existed too, so it never waits at "Preparando…"); turning it on again changes nothing; turning it off lets go of the device control once nothing is running on it.
 * @param {{ engaged: Set<string>, release: (sessionId: string) => Promise<unknown> | undefined, idle: (sessionId: string) => Promise<unknown> | undefined, drop: (sessionId: string) => Promise<unknown>, warm: (sessionId: string) => void }} deps
 */
export function createAgentControl({ engaged, release, idle, drop, warm }) {
  return {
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
      if (!engaged.has(sessionId)) await drop(sessionId);
    },
  };
}
