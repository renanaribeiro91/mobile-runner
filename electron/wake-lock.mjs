// @ts-check
const WORKING = new Set(['STARTING', 'RUNNING', 'APP_READY', 'STOPPING']);

/**
 * Keeps macOS App Nap off this app (and the core process it parents) while any session works: a minimized or hidden window otherwise gets background
 * priority, which slows builds several times over. One blocker serves every session and is released when none is left.
 * @param {{ start: (kind: 'prevent-app-suspension') => number, stop: (id: number) => void }} blocker
 */
export function createWakeLock(blocker) {
  const sessions = new Set();
  let lock = null;
  const sync = () => {
    if (sessions.size && lock === null) lock = blocker.start('prevent-app-suspension');
    else if (!sessions.size && lock !== null) { blocker.stop(lock); lock = null; }
  };
  return {
    note: ({ id, state }) => { if (WORKING.has(state)) sessions.add(id); else sessions.delete(id); sync(); },
    clear: () => { sessions.clear(); sync(); },
    count: () => sessions.size,
  };
}
