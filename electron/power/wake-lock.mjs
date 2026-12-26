// @ts-check
import { WORKING } from './wake-lock.constants.mjs';

/**
 * Keeps macOS App Nap off this app (and the core process it parents) while any session works: a minimized or hidden window otherwise gets background
 * priority, which slows builds several times over. One blocker serves every session and is released when none is left.
 * `prevent-display-sleep` also keeps the display on: what mirroring phones needs.
 * @param {{ start: (kind: 'prevent-app-suspension' | 'prevent-display-sleep') => number, stop: (id: number) => void }} blocker @param {'prevent-app-suspension' | 'prevent-display-sleep'} [kind]
 */
export function createWakeLock(blocker, kind = 'prevent-app-suspension') {
  /** @type {Map<string, string>} */
  const sessions = new Map();
  let lock = null;
  const sync = () => {
    if (sessions.size && lock === null) lock = blocker.start(kind);
    else if (!sessions.size && lock !== null) { blocker.stop(lock); lock = null; }
  };
  return {
    note: ({ id, state }) => { if (WORKING.has(state)) sessions.set(id, state); else sessions.delete(id); sync(); },
    clear: () => { sessions.clear(); sync(); },
    /** Those that closing the app would interrupt: one already stopping was asked to stop. */
    count: () => [...sessions.values()].filter(state => state !== 'STOPPING').length,
  };
}
