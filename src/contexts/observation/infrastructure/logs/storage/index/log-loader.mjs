// Brings what the session's log files hold into the index: the latest events at the start, and what another process adds afterwards.
import { stat } from 'node:fs/promises';
import { ownedPath } from '../../../../../../shared/files/paths/owned-paths.mjs';
import { appendedTo, breathe, newestOf } from '../../reading/log-reading.mjs';
import { APPEND_READ_MAX } from '../store/log-store.constants.mjs';

export function createLogLoader({ sessionRoot, index, writer, limits }) {
  let loadDropped = 0, loads = 0, knownSize = 0, knownInode = 0;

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
      if (size > limits().maxBytes) loadDropped++;
      if (!size || size > limits().maxBytes) continue;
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

  return {
    load, refresh,
    /** This process's own line went to the file: it is in the index already, unless someone else wrote before it. */
    wrote(before, after) { if (knownSize === before) knownSize = after; },
    dropped: () => loadDropped,
    loads: () => loads,
  };
}
