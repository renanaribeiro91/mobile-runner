import { open, readFile, stat, unlink } from 'node:fs/promises';
import { rename } from '../../../../shared/files/raw-fs.mjs';
import path from 'node:path';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { ownedPath } from '../../../../shared/files/owned-paths.mjs';
import { sanitizeLogEvent } from '../../../../shared/text/sanitize.mjs';
import { requireCondition } from '../../../../shared/domain/errors.mjs';

const SLICE_MS = 8;
/** Gives the event loop a turn when a loop of synchronous work has held it for a slice. @returns {Promise<number>} the start of the next slice */
const breathe = async started => performance.now() - started < SLICE_MS ? started : (await new Promise(setImmediate), performance.now());

const ajv = new Ajv(); addFormats(ajv);
const schema = JSON.parse(await readFile(new URL('../../../../contracts/log-event.schema.json', import.meta.url), 'utf8'));
const valid = ajv.compile(schema);

let idCounter = 0;
/** Time-ordered id of a log event: 9 base-36 digits of the millisecond, then a two-digit counter that tells apart events of the same millisecond and keeps their text order. */
export const newEventId = (ts = Date.now()) => `${ts.toString(36).padStart(9, '0')}-${(idCounter++ % 1296).toString(36).padStart(2, '0')}`;
/** The id of an event written before ids existed comes from its time alone. */
export const eventId = event => event.id ?? `${Date.parse(event.ts).toString(36).padStart(9, '0')}-0`;

/** Up to `wanted` lines from the end of a file of `size` bytes, newest first: it reads a growing window from the end, never the whole file. @param {string} file @param {number} size @param {number} wanted @returns {Promise<Buffer[]>} */
async function tailLines(file, size, wanted) {
  const handle = await open(file, 'r');
  try {
    for (let window = 1024 * 1024; ; window *= 4) {
      const length = Math.min(window, size);
      const buffer = Buffer.alloc(length);
      await handle.read(buffer, 0, length, size - length);
      const whole = length === size;
      const lines = [];
      let end = length;
      while (end > 0 && lines.length < wanted) {
        const start = buffer.lastIndexOf(10, end - 1) + 1;
        if (start === 0 && !whole) break;
        if (end > start) lines.push(buffer.subarray(start, end));
        end = start - 1;
      }
      if (lines.length >= wanted || whole) return lines;
    }
  } finally { await handle.close(); }
}

/**
 * What a log line shows. The app's own traffic is kept as it arrived (owner's decision): the console text and the Runner browser's
 * request lines are not redacted. A coded HTTP record keeps only its code (the native proxy's metadata); everything the Runner
 * itself writes (build, Runner, device logs) is redacted so its own secrets never reach a log.
 */
const redacted = event => {
  const clean = sanitizeLogEvent(event);
  return event.lines ? { ...clean, lines: clean.message.split('\n') } : clean;
};
export const shownLog = event => event.channel === 'console' || (event.channel === 'http' && !event.code) ? event
  : event.channel === 'http' ? { ...event, message: `HTTP ${event.code}` } : redacted(event);

/** Most lines of the device's own log the index keeps (the other origins have their own room). */
const NATIVE_INDEXED = 3000;
const EVICTED_KEPT = 50000;
const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;
const APPEND_READ_MAX = 4 * 1024 * 1024;
export function createLogStore({ sessionRoot, sessionId, maxBytes = DEFAULT_MAX_BYTES, maxIndexed = 10000, onBatch, batchIntervalMs = 100, batchSize = 200 }) {
  requireCondition(Number.isSafeInteger(maxBytes) && maxBytes > 0 && Number.isSafeInteger(maxIndexed) && maxIndexed > 0, 'LOG_BUDGET_INVALID');
  requireCondition((onBatch === undefined || typeof onBatch === 'function') && Number.isSafeInteger(batchIntervalMs) && batchIntervalMs > 0 && Number.isSafeInteger(batchSize) && batchSize > 0, 'LOG_BATCH_CONFIG_INVALID');
  let dropped = 0;
  let loadDropped = 0;
  let loads = 0;
  let knownSize = 0;
  let knownInode = 0;
  let closed = false;
  const index = new Map();
  // Position of each event in append order: the cursor of a reader, whatever order the public ids sort in.
  const seqs = new Map();
  const seqOfId = new Map();
  // Where a reader's cursor was when its event left the index, so a reader paging forward never gets the whole index again.
  const evictedSeqs = new Map();
  let seq = 0;
  let indexBytes = 0;
  let batch = [];
  let batchBytes = 0;
  let batchTimer;
  let delivery = Promise.resolve();
  let pendingBatches = 0;
  const maxLineBytes = () => Math.min(maxBytes, 1024 * 1024);
  const maxIndexBytes = 8 * 1024 * 1024;
  const maxBatchBytes = 1024 * 1024;
  let writer;
  let writerSize = 0;
  function dispatchBatch() {
    clearTimeout(batchTimer);
    batchTimer = undefined;
    if (!onBatch || batch.length === 0) return;
    const events = batch;
    batch = [];
    batchBytes = 0;
    // The persisted spool remains replayable if a slow UI consumer falls behind.
    if (pendingBatches >= 2) { dropped += events.length; return delivery; }
    pendingBatches++;
    const work = delivery.then(() => onBatch(events));
    delivery = work.catch(() => { dropped += events.length; }).finally(() => { pendingBatches--; });
    return work;
  }
  function queueBatch(event, bytes) {
    if (!onBatch) return;
    if (batch.length && batchBytes + bytes > maxBatchBytes) void dispatchBatch()?.catch(() => {});
    batch.push(event);
    batchBytes += bytes;
    if (batch.length >= batchSize || batchBytes >= maxBatchBytes) { void dispatchBatch()?.catch(() => {}); return; }
    if (!batchTimer) {
      batchTimer = setTimeout(() => { void dispatchBatch()?.catch(() => {}); }, batchIntervalMs);
      batchTimer.unref?.();
    }
  }
  /** The device's own log is the loud origin: it has an index of its own, so it can never push the runner, the build, the app's console or its requests out of the window. */
  const isNative = event => event.channel === 'android' || event.channel === 'ios';
  const maxNative = Math.min(NATIVE_INDEXED, maxIndexed);
  const natives = new Set();
  const others = new Set();
  const evict = event => {
    indexBytes -= index.get(event);
    index.delete(event); natives.delete(event); others.delete(event);
    const id = eventId(event);
    evictedSeqs.set(id, seqs.get(event));
    if (evictedSeqs.size > EVICTED_KEPT) evictedSeqs.delete(evictedSeqs.keys().next().value);
    seqOfId.delete(id);
    seqs.delete(event);
  };
  const oldestOther = () => others.values().next().value;
  const remember = (event, bytes = Buffer.byteLength(JSON.stringify(event))) => {
    if (bytes > maxIndexBytes) return;
    const native = isNative(event);
    if (native) while (natives.size >= maxNative) evict(natives.values().next().value);
    else while (index.size - natives.size >= maxIndexed) evict(/** @type {any} */ (oldestOther()));
    // Out of bytes: the device's lines go first.
    while (index.size && indexBytes + bytes > maxIndexBytes) evict(natives.size ? natives.values().next().value : index.keys().next().value);
    index.set(event, bytes);
    (native ? natives : others).add(event);
    seqs.set(event, ++seq);
    seqOfId.set(eventId(event), seq);
    indexBytes += bytes;
  };
  /** The newest valid events of a file the index still has room for, newest first: read from the end and only as far as the two quotas need. */
  async function newestOf(file, size, room) {
    const accepted = [];
    let wanted = room.other + room.native;
    for (;;) {
      accepted.length = 0; let other = 0, native = 0;
      const lines = await tailLines(file, size, wanted);
      let started = performance.now();
      for (const line of lines) {
        started = await breathe(started);
        let event;
        if (line.length > maxLineBytes()) { loadDropped++; continue; }
        try { event = JSON.parse(line.toString('utf8')); } catch { loadDropped++; continue; }
        if (!valid(event) || event.sessionId !== sessionId) { loadDropped++; continue; }
        const shown = shownLog(event);
        if (isNative(shown) ? native < room.native : other < room.other) { accepted.push(shown); if (isNative(shown)) native++; else other++; }
      }
      // A window full of one origin can hide the other: read further back until the others fit or the file ends.
      // The device's own lines are searched for no further than twice the window: a file without them must not be read whole.
      if (lines.length < wanted || (other >= room.other && (native >= room.native || wanted >= 2 * (room.other + room.native)))) return { accepted, other, native };
      wanted = other >= room.other ? 2 * (room.other + room.native) : wanted * 4;
    }
  }
  async function loadIndex() {
    index.clear(); natives.clear(); others.clear(); seqs.clear(); seqOfId.clear(); evictedSeqs.clear(); seq = 0; indexBytes = 0; loadDropped = 0; loads++;
    const current = await statOfLog();
    knownSize = current.size; knownInode = current.ino;
    const kept = [];
    const room = { other: maxIndexed, native: maxNative };
    for (const name of ['events.jsonl', 'events.previous.jsonl']) {
      if (room.other <= 0 && room.native <= 0) break;
      const file = await ownedPath(sessionRoot, name);
      let size;
      try { size = (await stat(file)).size; } catch (error) { if (error.code === 'ENOENT') continue; throw error; }
      if (size > maxBytes) { loadDropped++; continue; }
      try {
        const found = await newestOf(file, size, room);
        kept.push(...found.accepted); room.other -= found.other; room.native -= found.native;
      } catch (error) {
        if (error.code !== 'ENOENT') throw error;
      }
    }
    let started = performance.now();
    for (const event of kept.reverse()) { remember(event); started = await breathe(started); }
  }
  let pending = loadIndex();
  // A store may be created before its first append/query. Keep initialization
  // failures observable by those operations without an unhandled rejection.
  pending.catch(() => {});
  async function persist(input) {
    const source = { id: input.id ?? newEventId(), sessionId, channel: input.channel, severity: input.severity, message: Array.isArray(input.lines) ? input.lines.join('\n') : String(input.message ?? ''), ts: input.ts, ...(Array.isArray(input.lines) ? { lines: input.lines } : {}), ...(input.count > 1 ? { count: input.count } : {}), ...(input.source ? { source: input.source } : {}), ...(input.code === undefined ? {} : { code: input.code }), ...(input.detail === undefined ? {} : { detail: input.detail }) };
    requireCondition(valid(source), 'LOG_RECORD_INVALID');
    const event = shownLog(source);
    const line = JSON.stringify(event) + '\n', bytes = Buffer.byteLength(line);
    if (bytes > maxLineBytes()) { dropped++; return false; }
    const file = await ownedPath(sessionRoot, 'events.jsonl');
    if (!writer) {
      writer = await open(file, 'a', 0o600);
      await writer.chmod(0o600);
      writerSize = (await writer.stat()).size;
    }
    const synced = knownSize === writerSize;
    if (writerSize + bytes > maxBytes) {
      await writer.sync();
      await writer.close(); writer = undefined;
      const previous = await ownedPath(sessionRoot, 'events.previous.jsonl');
      await unlink(previous).catch(error => { if (error.code !== 'ENOENT') throw error; });
      await rename(file, previous);
      writer = await open(file, 'a', 0o600);
      await writer.chmod(0o600);
      writerSize = 0;
    }
    await writer.writeFile(line);
    writerSize += bytes;
    if (synced) knownSize = writerSize;
    remember(event, bytes - 1);
    queueBatch(event, bytes - 1);
    return true;
  }
  async function statOfLog() {
    return stat(await ownedPath(sessionRoot, 'events.jsonl')).then(file => ({ size: file.size, ino: file.ino }), error => { if (error.code === 'ENOENT') return { size: 0, ino: 0 }; throw error; });
  }
  /** A reader of a file another process writes takes only the bytes added since it last looked. */
  async function readAppended(size) {
    const handle = await open(await ownedPath(sessionRoot, 'events.jsonl'), 'r');
    let chunk;
    try { chunk = Buffer.alloc(size - knownSize); await handle.read(chunk, 0, chunk.length, knownSize); } finally { await handle.close(); }
    const end = chunk.lastIndexOf(10) + 1;
    let start = 0;
    let started = performance.now();
    while (start < end) {
      const stop = chunk.indexOf(10, start);
      const line = chunk.subarray(start, stop); start = stop + 1;
      started = await breathe(started);
      let event;
      if (line.length > maxLineBytes()) { loadDropped++; continue; }
      try { event = JSON.parse(line.toString('utf8')); } catch { loadDropped++; continue; }
      if (!valid(event) || event.sessionId !== sessionId) { loadDropped++; continue; }
      remember(shownLog(event));
    }
    knownSize += end;
  }
  async function refresh() {
    const { size, ino } = await statOfLog();
    if (size === knownSize) return;
    if (!writer && size > knownSize && ino === knownInode && size - knownSize <= APPEND_READ_MAX) await readAppended(size);
    else await loadIndex();
  }
  return {
    append(event) {
      requireCondition(!closed, 'LOG_STORE_CLOSED');
      const work = pending.then(() => persist(event)).then(stored => { if (stored) for (const listener of appendListeners) listener(sessionId); return stored; });
      pending = work.catch(() => {});
      return work;
    },
    /**
     * `after` and `until` are ids of events already seen, resolved to their place in append order (never to the order the ids sort in):
     * after a cursor the OLDEST `limit` events come back, so a reader paging forward skips nothing.
     */
    async query({ channel, severity, limit, after, until } = {}) {
      requireCondition(limit === undefined || (Number.isSafeInteger(limit) && limit > 0), 'LOG_QUERY_INVALID');
      const work = pending.then(refresh);
      pending = work.catch(() => {});
      await work;
      let ordered = [...index.keys()];
      if (after !== undefined) {
        const mark = seqOfId.get(after) ?? evictedSeqs.get(after) ?? 0;
        let from = ordered.length;
        while (from > 0 && seqs.get(ordered[from - 1]) > mark) from--;
        ordered = ordered.slice(from);
      }
      if (until !== undefined && seqOfId.has(until)) ordered = ordered.filter(event => seqs.get(event) <= seqOfId.get(until));
      const matches = ordered.filter(event => (!channel || event.channel === channel) && (!severity || event.severity === severity));
      const page = limit === undefined ? matches : after === undefined ? matches.slice(-limit) : matches.slice(0, limit);
      return page.map(event => ({ ...event }));
    },
    async flush() { await pending; const work = dispatchBatch(); if (work) await work; await delivery; if (writer) await writer.sync(); },
    async close() { closed = true; try { await this.flush(); } finally { if (writer) { await writer.close(); writer = undefined; } } },
    status() { return { dropped: dropped + loadDropped, indexed: index.size, loads }; },
    setMaxBytes(value) { requireCondition(Number.isSafeInteger(value) && value > 0, 'LOG_BUDGET_INVALID'); maxBytes = value; },
  };
}

/** Who is told that a session wrote a log (once per stored event, with the session id): the push that replaces readers asking again and again. */
const appendListeners = new Set();
export const onLogAppended = listener => { appendListeners.add(listener); return () => appendListeners.delete(listener); };

const IDLE_READERS = 4;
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
