// @ts-check

/** A session whose device the Runner can still drive: any other state ends its controller. */
export const CONTROL_STATES = new Set(['RUNNING', 'APP_READY']);

/**
 * The device controllers a core holds, one per live session. `open(sessionId)` makes `{ control, close }` on first use; `drop` closes it
 * (the helper agent on the device stops) when the session ends, and `dropAll` does it for every session when the core stops.
 * @param {{ open: (sessionId: string) => { control: any, close?: () => Promise<void> | void } }} deps
 */
export function createControlRegistry({ open }) {
  /** @type {Map<string, { control: any, close?: () => Promise<void> | void, screen?: () => Promise<{ url: string, size: { width: number, height: number } }> }>} */
  const held = new Map();
  /** @param {string} sessionId */
  const drop = sessionId => {
    const entry = held.get(sessionId);
    held.delete(sessionId);
    return Promise.resolve().then(() => entry?.close?.()).catch(() => {});
  };
  return {
    /** @param {string} sessionId */
    of(sessionId) {
      let entry = held.get(sessionId);
      if (!entry) { entry = open(sessionId); held.set(sessionId, entry); }
      return entry.control;
    },
    /** Where the session's live screen comes from, when its device streams through the controller (iPhone, Simulator). @param {string} sessionId */
    screenOf(sessionId) {
      this.of(sessionId);
      const screen = held.get(sessionId)?.screen;
      if (!screen) throw Object.assign(new Error(), { code: 'OPERATION_UNSUPPORTED' });
      return screen;
    },
    /** The controller if the session already has one: asking never makes one. @param {string} sessionId */
    peek: sessionId => held.get(sessionId)?.control,
    drop,
    dropAll: () => Promise.all([...held.keys()].map(drop)),
  };
}
