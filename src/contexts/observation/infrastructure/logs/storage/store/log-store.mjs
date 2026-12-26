import { requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { createLogBatches } from '../writing/log-batches.mjs';
import { newEventId, shownLog, validLogEvent } from '../../reading/log-event.mjs';
import { createLogIndex } from '../index/log-index.mjs';
import { createLogLoader } from '../index/log-loader.mjs';
import { longestLine } from '../../reading/log-reading.mjs';
import { createLogWriter } from '../writing/log-writer.mjs';
import { DEFAULT_MAX_BYTES } from './log-store.constants.mjs';
import { createListeners } from '../../../../../../shared/domain/events/listeners.mjs';

const positive = value => Number.isSafeInteger(value) && value > 0;

/** Who is told that a session wrote a log (once per stored event, with the session id): the push that replaces readers asking again and again. */
const appended = createListeners();
export const onLogAppended = appended.add;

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
  const reader = createLogLoader({ sessionRoot, index, writer, limits: () => ({ sessionId, maxBytes }) });
  let dropped = 0, closed = false;

  async function persist(input) {
    const source = eventFrom(input, sessionId);
    requireCondition(validLogEvent(source), 'LOG_RECORD_INVALID');
    const event = shownLog(source);
    const line = `${JSON.stringify(event)}\n`, bytes = Buffer.byteLength(line);
    if (bytes > longestLine(maxBytes)) { dropped++; return false; }
    const { before, after } = await writer.write(line, bytes, maxBytes);
    reader.wrote(before, after);
    index.add(event, bytes - 1);
    batches.add(event, bytes - 1);
    return true;
  }

  /** Everything on the file goes one at a time, in the order it was asked; a failure goes to who asked. */
  let pending = reader.load();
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
        if (stored) appended.tell(sessionId);
        return stored;
      });
    },
    /**
     * `after` and `until` are ids of events already seen, resolved to their place in append order (never to the order the ids sort in):
     * after a cursor the OLDEST `limit` events come back, so a reader paging forward skips nothing.
     */
    async query({ channel, severity, limit, after, until } = {}) {
      requireCondition(limit === undefined || positive(limit), 'LOG_QUERY_INVALID');
      await inOrder(reader.refresh);
      const matches = index.between(after, until).filter(event => (!channel || event.channel === channel) && (!severity || event.severity === severity));
      const page = limit === undefined ? matches : after === undefined ? matches.slice(-limit) : matches.slice(0, limit);
      return page.map(event => ({ ...event }));
    },
    async close() { closed = true; try { await flush(); } finally { await writer.close(); } },
    status: () => ({ dropped: dropped + reader.dropped() + batches.dropped(), indexed: index.size(), loads: reader.loads() }),
    setMaxBytes(value) { requireCondition(positive(value), 'LOG_BUDGET_INVALID'); maxBytes = value; },
  };
}
