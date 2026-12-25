import { constants } from 'node:fs';
import { open, readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import { shownLog } from '../../contexts/observation/infrastructure/logs/reading/log-event.mjs';
import { requireCondition } from '../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../shared/files/owned-paths.mjs';

const INTERVAL_MS = 200;
const READ_BYTES = 64 * 1024;
const LINE_BYTES = 1024 * 1024;
const HISTORY_BYTES = 8 * 1024 * 1024;
const FILES = ['events.previous.jsonl', 'events.jsonl'];

const schema = JSON.parse(await readFile(new URL('../../contracts/log-event.schema.json', import.meta.url), 'utf8'));
const ajv = new Ajv();
addFormats(ajv);
const isLogEvent = ajv.compile(schema);

const newCursor = () => ({ offset: 0, pending: Buffer.alloc(0), dropping: false });

function parsed(line) {
  try { return JSON.parse(line.toString('utf8')); } catch { return null; /* a line still being written, or not a record */ }
}

/** Takes the lines a chunk completes; one over the limit is dropped to its end. */
function takeLines(cursor, chunk) {
  const lines = [];
  for (let start = 0; start < chunk.length;) {
    const end = chunk.indexOf(10, start), piece = chunk.subarray(start, end === -1 ? chunk.length : end);
    if (!cursor.dropping && cursor.pending.length + piece.length > LINE_BYTES) Object.assign(cursor, { pending: Buffer.alloc(0), dropping: true });
    if (!cursor.dropping) cursor.pending = Buffer.concat([cursor.pending, piece]);
    if (end === -1) break;
    if (!cursor.dropping && cursor.pending.length) lines.push(cursor.pending);
    Object.assign(cursor, { pending: Buffer.alloc(0), dropping: false });
    start = end + 1;
  }
  return lines;
}

/** Reads the files of a session's log from where each one stopped, whichever name rotation gives it. */
function createScanner({ sessionRoot, wanted, maxBytes, signal }) {
  const cursors = new Map();
  async function readNew(name, seen, consume) {
    let handle;
    try {
      const file = await ownedPath(sessionRoot, name, { existing: true });
      handle = await open(file, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0));
      const info = await handle.stat();
      requireCondition(info.isFile() && info.nlink === 1, 'PATH_ESCAPE');
      if (info.size > maxBytes) return;
      const key = `${info.dev}:${info.ino}`;
      seen.add(key);
      if (!cursors.has(key) || info.size < cursors.get(key).offset) cursors.set(key, newCursor());
      const cursor = cursors.get(key);
      while (!signal?.aborted && cursor.offset < info.size) {
        const chunk = Buffer.allocUnsafe(Math.min(READ_BYTES, info.size - cursor.offset));
        const { bytesRead } = await handle.read(chunk, 0, chunk.length, cursor.offset);
        if (bytesRead === 0) break;
        cursor.offset += bytesRead;
        for (const line of takeLines(cursor, chunk.subarray(0, bytesRead))) {
          const event = parsed(line);
          // Match the store's security boundary: HTTP messages contain only safe metadata.
          if (event && isLogEvent(event) && wanted(event)) await consume(shownLog(event));
        }
      }
    } catch (error) {
      if (error.code !== 'ENOENT') throw error;
    } finally { await handle?.close(); }
  }
  return async function scan(consume) {
    const seen = new Set();
    for (const name of FILES) if (!signal?.aborted) await readNew(name, seen, consume);
    for (const key of cursors.keys()) if (!seen.has(key)) cursors.delete(key);
  };
}

/** The last events of a session and then each new one, until `signal` stops it. */
export async function followLogs({ sessionRoot, sessionId, channel, severity, limit, maxBytes, signal, emit }) {
  const wanted = event => event.sessionId === sessionId && (!channel || event.channel === channel) && (!severity || event.severity === severity);
  const scan = createScanner({ sessionRoot, wanted, maxBytes, signal });
  const history = [];
  let historyBytes = 0;
  try {
    await scan(event => {
      const bytes = Buffer.byteLength(JSON.stringify(event));
      history.push({ event, bytes });
      historyBytes += bytes;
      while (history.length > limit || historyBytes > HISTORY_BYTES) historyBytes -= history.shift().bytes;
    });
    for (const { event } of history) { if (signal?.aborted) break; await emit(event); }
    while (!signal?.aborted) {
      await delay(INTERVAL_MS, undefined, { signal });
      await scan(emit);
    }
  } catch (error) {
    if (!(signal?.aborted && error.name === 'AbortError')) throw error;
  }
  return { status: 'CANCELLED' };
}
