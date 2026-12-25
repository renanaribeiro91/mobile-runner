import { MAX_BATCH_BYTES, MAX_PENDING } from './log-batches.constants.mjs';

/** Hands stored events to a consumer in groups, one group at a time. The file stays replayable: a consumer that falls behind loses groups, counted in `dropped`. */
export function createLogBatches({ onBatch, batchIntervalMs, batchSize }) {
  let batch = [], batchBytes = 0, timer, delivery = Promise.resolve(), pending = 0, dropped = 0;

  function dispatch() {
    clearTimeout(timer);
    timer = undefined;
    if (batch.length === 0) return undefined;
    const events = batch;
    batch = [];
    batchBytes = 0;
    if (pending >= MAX_PENDING) { dropped += events.length; return delivery; }
    pending++;
    const work = delivery.then(() => onBatch(events));
    delivery = work.catch(() => { dropped += events.length; }).finally(() => { pending--; });
    return work;
  }
  const send = () => { dispatch()?.catch(() => {}); };

  function add(event, bytes) {
    if (!onBatch) return;
    if (batch.length && batchBytes + bytes > MAX_BATCH_BYTES) send();
    batch.push(event);
    batchBytes += bytes;
    if (batch.length >= batchSize || batchBytes >= MAX_BATCH_BYTES) send();
    else timer ??= setTimeout(send, batchIntervalMs).unref();
  }

  return { add, dropped: () => dropped, async flush() { await dispatch(); await delivery; } };
}
