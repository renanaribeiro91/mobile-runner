import { stat } from 'node:fs/promises';
import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../../shared/files/owned-paths.mjs';
import { createLogBatches } from './log-batches.mjs';
import { newEventId, shownLog, validLogEvent } from '../reading/log-event.mjs';
import { createLogIndex } from './log-index.mjs';
import { appendedTo, breathe, longestLine, newestOf } from '../reading/log-reading.mjs';
import { createLogWriter } from './log-writer.mjs';

export const DEFAULT_MAX_BYTES = 50 * 1024 * 1024;
const APPEND_READ_MAX = 4 * 1024 * 1024;
const positive = value => Number.isSafeInteger(value) && value > 0;

/** Who is told that a session wrote a log (once per stored event, with the session id): the push that replaces readers asking again and again. */
const appendListeners = new Set();
export const onLogAppended = listener => { appendListeners.add(listener); return () => appendListeners.delete(listener); };

const eventFrom = (input, sessionId) => ({ id: input.id ?? newEventId(), sessionId, channel: input.channel, severity: input.severity,
  message: Array.isArray(input.lines) ? input.lines.join('\n') : String(input.message ?? ''), ts: input.ts, ...(Array.isArray(input.lines) ? { lines: input.lines } : {}),
  ...(input.count > 1 ? { count: input.count } : {}), ...(input.source ? { source: input.source } : {}), ...(input.code === undefined ? {} : { code: input.code }), ...(input.detail === undefined ? {} : { detail: input.detail }) });

/** The log of one session: a file, and the latest events of it in memory. */
export function createLogStore({ sessionRoot, sessionId, maxBytes = DEFAULT_MAX_BYTES, maxIndexed = 10000, onBatch, batchIntervalMs = 100, batchSize = 200 }) {
  requireCondition(positive(maxBytes) && positive(maxIndexed), 'LOG_BUDGET_INVALID');
  requireCondition((onBatch === undefined || typeof onBatch === 'function') && positive(batchIntervalMs) && positive(batchSize), 'LOG_BATCH_CONFIG_INVALID');
  const index = createLogIndex(maxIndexed);
  const writer = createLogWriter(sessionRoot);
  const batches = createLogBatches({ onBatch, batchIntervalMs, batchSize });
  let dropped = 0, loadDropped = 0, loads = 0, knownSize = 0, knownInode = 0, closed = false;
  const limits = () => ({ sessionId, maxBytes });

  async function fileOf(name) {
    const file = await ownedPath(sessionRoot, name);
    return stat(file).then(({ size, ino }) => ({ file, size, ino }), error => { if (error.code === 'ENOENT') return { file, size: 0, ino: 0 }; throw error; });
  }

  async function load() {
    index.clear();
    loadDropped = 0; loads++;
    const current = await fileOf('events.jsonl');
    knownSize = current.size; knownInode = current.ino;
    const kept = [], room = index.room();
    for (const name of ['events.jsonl', 'events.previous.jsonl']) {
      if (room.other <= 0 && room.device <= 0) break;
      const { file, size } = await fileOf(name);
      if (size > maxBytes) loadDropped++;
      if (!size || size > maxBytes) continue;
      try {
        const found = await newestOf(file, size, room, limits());
        kept.push(...found.accepted);
        room.other -= found.other; room.device -= found.device; loadDropped += found.dropped;
      } catch (error) { if (error.code !== 'ENOENT') throw error; }
    }
    let started = performance.now();
    for (const event of kept.reverse()) { index.add(event); started = await breathe(started); }
  }

  /** A reader of a file another process writes takes only the bytes added since it last looked. */
  async function refresh() {
    const { file, size, ino } = await fileOf('events.jsonl');
    if (size === knownSize) return;
    if (writer.writing() || size < knownSize || ino !== knownInode || size - knownSize > APPEND_READ_MAX) return load();
    const added = await appendedTo(file, knownSize, size, limits());
    for (const event of added.events) index.add(event);
    loadDropped += added.dropped;
    knownSize += added.read;
  }

  async function persist(input) {
    const source = eventFrom(input, sessionId);
    requireCondition(validLogEvent(source), 'LOG_RECORD_INVALID');
    const event = shownLog(source);
    const line = `${JSON.stringify(event)}\n`, bytes = Buffer.byteLength(line);
    if (bytes > longestLine(maxBytes)) { dropped++; return false; }
    const { before, after } = await writer.write(line, bytes, maxBytes);
    if (knownSize === before) knownSize = after;
    index.add(event, bytes - 1);
    batches.add(event, bytes - 1);
    return true;
  }

  /** Everything on the file goes one at a time, in the order it was asked; a failure goes to who asked. */
  let pending = load();
  pending.catch(() => {});
  function inOrder(work) {
    const done = pending.then(work);
    pending = done.catch(() => {});
    return done;
  }

  async function flush() {
    await pending;
    await batches.flush();
    await writer.sync();
  }

  return {
    flush,
    append(event) {
      requireCondition(!closed, 'LOG_STORE_CLOSED');
      return inOrder(async () => {
        const stored = await persist(event);
        if (stored) for (const listener of appendListeners) listener(sessionId);
        return stored;
      });
    },
    /**
     * `after` and `until` are ids of events already seen, resolved to their place in append order (never to the order the ids sort in):
     * after a cursor the OLDEST `limit` events come back, so a reader paging forward skips nothing.
     */
    async query({ channel, severity, limit, after, until } = {}) {
      requireCondition(limit === undefined || positive(limit), 'LOG_QUERY_INVALID');
      await inOrder(refresh);
      const matches = index.between(after, until).filter(event => (!channel || event.channel === channel) && (!severity || event.severity === severity));
      const page = limit === undefined ? matches : after === undefined ? matches.slice(-limit) : matches.slice(0, limit);
      return page.map(event => ({ ...event }));
    },
    async close() { closed = true; try { await flush(); } finally { await writer.close(); } },
    status: () => ({ dropped: dropped + loadDropped + batches.dropped(), indexed: index.size(), loads }),
    setMaxBytes(value) { requireCondition(positive(value), 'LOG_BUDGET_INVALID'); maxBytes = value; },
  };
}
