import path from 'node:path';
import { createLogStore } from './log-store.mjs';
import { DEFAULT_MAX_BYTES } from './log-store.constants.mjs';
import { IDLE_READERS } from './shared-log-stores.constants.mjs';

const held = new Map();
const idle = new Map();
let sharedMaxBytes = DEFAULT_MAX_BYTES;
const keyOf = (sessionRoot, sessionId) => `${path.resolve(sessionRoot)}\0${sessionId}`;
const share = store => ({ ...store, close: () => store.flush() });

/**
 * The one log store of a session in this process: appends and queries share its index, so a query never re-reads the file.
 * Writers hold their store until `releaseLogStore`; readers of sessions nobody writes keep only the last few open. `close()` on
 * the returned store only flushes; releasing is what closes it.
 */
export function sessionLogStore({ sessionRoot, sessionId, reader = false }) {
  const key = keyOf(sessionRoot, sessionId);
  let entry = held.get(key);
  if (entry) return entry.shared;
  entry = idle.get(key);
  if (entry) {
    idle.delete(key);
    if (reader) idle.set(key, entry); else held.set(key, entry);
    return entry.shared;
  }
  const store = createLogStore({ sessionRoot, sessionId, maxBytes: sharedMaxBytes });
  entry = { store, shared: share(store) };
  if (!reader) { held.set(key, entry); return entry.shared; }
  idle.set(key, entry);
  while (idle.size > IDLE_READERS) {
    const oldest = idle.keys().next().value;
    void idle.get(oldest).store.close().catch(() => {});
    idle.delete(oldest);
  }
  return entry.shared;
}

/** Closes and forgets the session's store, for a session that stopped, failed or was removed. */
export async function releaseLogStore(sessionRoot, sessionId) {
  const key = keyOf(sessionRoot, sessionId);
  const entries = [held.get(key), idle.get(key)].filter(Boolean);
  held.delete(key); idle.delete(key);
  await Promise.all(entries.map(entry => entry.store.close().catch(() => {})));
}

export async function closeLogStores() {
  const entries = [...held.values(), ...idle.values()];
  held.clear(); idle.clear();
  await Promise.all(entries.map(entry => entry.store.close().catch(() => {})));
}

/** The size budget (`logMaxBytes` setting) of every store, open or opened later. */
export function setLogMaxBytes(value) {
  sharedMaxBytes = value;
  for (const { store } of [...held.values(), ...idle.values()]) store.setMaxBytes(value);
}
