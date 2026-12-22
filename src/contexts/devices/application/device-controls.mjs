// @ts-check
import { createRefTable } from '../domain/device-tree.mjs';

/** A session whose device the Runner can still drive: any other state ends its controller. */
export const CONTROL_STATES = new Set(['RUNNING', 'APP_READY']);

/** What a control that lost its agent answers with: the session has not ended, the agent is gone (a `pending` one is still opening and is asked again, not restarted). */
const lostAgent = (/** @type {any} */ error) => error?.code === 'WDA_UNAVAILABLE' && !error?.details?.pending && !error?.pending;
/** `send` repeats only when the request cannot have reached the device (`maybeSent` marks a timeout or an unreadable answer): a tap already applied is never tapped twice. */
const RETRIED = ['observe', 'send', 'wait', 'screenshot'];

/**
 * The device controllers a core holds, one per live session. `open(sessionId)` makes `{ control, close }` on first use; `drop` closes it
 * (the helper agent on the device stops) when the session ends, and `dropAll` does it for every session when the core stops.
 * The element refs and the reading counter belong to the session, not to the controller: a controller that restarts after the device came back (`drop` with `keepRefs`) continues the same numbering, so refs and `obs` the agent holds stay true.
 * @param {{ open: (sessionId: string, refs: ReturnType<typeof createRefTable>) => { control: any, close?: () => Promise<void> | void, warm?: () => void } }} deps
 */
export function createControlRegistry({ open }) {
  /** @type {Map<string, ReturnType<typeof createRefTable>>} */
  const refs = new Map();
  /** @type {Map<string, { control: any, close?: () => Promise<void> | void, warm?: () => void, screen?: () => Promise<{ url: string, size: { width: number, height: number } }> }>} */
  const held = new Map();
  /** One repair per session at a time: calls that lose the agent together wait for the same new control. @type {Map<string, Promise<any>>} */
  const repairing = new Map();
  /** @param {string} sessionId @param {any} old */
  const repaired = (sessionId, old) => {
    let task = repairing.get(sessionId);
    if (!task) {
      task = (async () => {
        await Promise.resolve().then(() => old.close?.()).catch(() => {});
        if (held.get(sessionId) !== old) return held.get(sessionId);
        try { const next = make(sessionId); held.set(sessionId, next); return next; } catch { return undefined; }
      })().finally(() => repairing.delete(sessionId));
      repairing.set(sessionId, task);
    }
    return task;
  };
  /** @param {string} sessionId */
  function make(sessionId) {
    const table = refs.get(sessionId) ?? createRefTable();
    refs.set(sessionId, table);
    const opened = open(sessionId, table);
    /** @type {any} */
    const entry = { ...opened, raw: opened.control };
    // A control whose agent died is made again once, with the session's refs, and the call is repeated on it: the caller sees the result, not the loss.
    const guarded = Object.fromEntries(RETRIED.filter(name => typeof opened.control?.[name] === 'function').map(name => [name, async (/** @type {any[]} */ ...args) => {
      try { return await opened.control[name](...args); }
      catch (error) {
        if (!lostAgent(error) || (name === 'send' && /** @type {any} */ (error).details?.maybeSent)) throw error;
        const next = await (held.get(sessionId) === entry || repairing.has(sessionId) ? repaired(sessionId, entry) : held.get(sessionId));
        if (!next) throw error;
        return next.raw[name](...args);
      }
    }]));
    entry.control = { ...opened.control, ...guarded };
    return entry;
  }
  /** @param {string} sessionId @param {{ keepRefs?: boolean }} [options] */
  const drop = (sessionId, { keepRefs = false } = {}) => {
    const entry = held.get(sessionId);
    held.delete(sessionId);
    if (!keepRefs) refs.delete(sessionId);
    return Promise.resolve().then(() => entry?.close?.()).catch(() => {});
  };
  return {
    /** @param {string} sessionId */
    of(sessionId) {
      let entry = held.get(sessionId);
      if (!entry) {
        entry = make(sessionId);
        held.set(sessionId, entry);
      }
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
    /** Starts the device agent of a control that was made while the switch was off, so turning the switch on never waits for the first action. @param {string} sessionId */
    warm: sessionId => held.get(sessionId)?.warm?.(),
    drop,
    dropAll: () => Promise.all([...held.keys()].map(id => drop(id))),
  };
}
