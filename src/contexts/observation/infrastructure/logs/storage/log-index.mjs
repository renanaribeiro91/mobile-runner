import { eventId, isDeviceLog } from '../reading/log-event.mjs';

/** Most lines of the device's own log the index keeps (the other origins have their own room). */
const DEVICE_INDEXED = 3000;
const EVICTED_KEPT = 50000;
const MAX_INDEX_BYTES = 8 * 1024 * 1024;
const firstOf = events => events.values().next().value;

/**
 * The latest events of a session, in memory. The device's own log has room of its own, so it can never push the runner, the build, the app's console or its requests out of the window.
 * The cursor of a reader is the position of its event in append order, whatever order the public ids sort in; it survives the event leaving the index, so a reader paging forward never gets the whole index again.
 */
export function createLogIndex(maxIndexed) {
  const maxDevice = Math.min(DEVICE_INDEXED, maxIndexed);
  const index = new Map(), device = new Set(), others = new Set();
  const positions = new Map(), positionOfId = new Map(), evicted = new Map();
  let position = 0, indexBytes = 0;

  function clear() {
    for (const kept of [index, device, others, positions, positionOfId, evicted]) kept.clear();
    position = 0; indexBytes = 0;
  }

  function evict(event) {
    const id = eventId(event);
    indexBytes -= index.get(event);
    evicted.set(id, positions.get(event));
    if (evicted.size > EVICTED_KEPT) evicted.delete(evicted.keys().next().value);
    index.delete(event); device.delete(event); others.delete(event); positions.delete(event); positionOfId.delete(id);
  }

  function add(event, bytes = Buffer.byteLength(JSON.stringify(event))) {
    if (bytes > MAX_INDEX_BYTES) return;
    const [mine, room] = isDeviceLog(event) ? [device, maxDevice] : [others, maxIndexed];
    while (mine.size >= room) evict(firstOf(mine));
    // Out of bytes: the device's lines go first.
    while (index.size && indexBytes + bytes > MAX_INDEX_BYTES) evict(firstOf(device.size ? device : others));
    index.set(event, bytes);
    mine.add(event);
    positions.set(event, ++position);
    positionOfId.set(eventId(event), position);
    indexBytes += bytes;
  }

  /** The events after and up to the ones already seen, in append order. */
  function between(after, until) {
    let events = [...index.keys()];
    if (after !== undefined) {
      const mark = positionOfId.get(after) ?? evicted.get(after) ?? 0;
      let from = events.length;
      while (from > 0 && positions.get(events[from - 1]) > mark) from--;
      events = events.slice(from);
    }
    const last = until === undefined ? undefined : positionOfId.get(until);
    return last === undefined ? events : events.filter(event => positions.get(event) <= last);
  }

  return { add, between, clear, room: () => ({ other: maxIndexed, device: maxDevice }), size: () => index.size };
}
