import { open } from 'node:fs/promises';
import { isDeviceLog, shownLog, validLogEvent } from './log-event.mjs';
import { SLICE_MS, LINE_END } from './log-reading.constants.mjs';

/** Longest line kept: longer ones are dropped and counted. */
export const longestLine = maxBytes => Math.min(maxBytes, 1024 * 1024);

/** Gives the event loop a turn when a loop of synchronous work has held it for a slice. @returns {Promise<number>} the start of the next slice */
export const breathe = async started => performance.now() - started < SLICE_MS ? started : (await new Promise(setImmediate), performance.now());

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
        const start = buffer.lastIndexOf(LINE_END, end - 1) + 1;
        if (start === 0 && !whole) break;
        if (end > start) lines.push(buffer.subarray(start, end));
        end = start - 1;
      }
      if (lines.length >= wanted || whole) return lines;
    }
  } finally { await handle.close(); }
}

/** The event of one line of the file, as it is shown; nothing when the line is too long, broken or of another session. */
function eventOf(line, { sessionId, maxBytes }) {
  if (line.length > longestLine(maxBytes)) return undefined;
  try {
    const event = JSON.parse(line.toString('utf8'));
    return validLogEvent(event) && event.sessionId === sessionId ? shownLog(event) : undefined;
  } catch { return undefined; }
}

/** The newest valid events of a file the index still has room for, newest first: read from the end and only as far as the two quotas need. `dropped` counts the lines that could not be used. */
export async function newestOf(file, size, room, limits) {
  const every = 2 * (room.other + room.device);
  let wanted = room.other + room.device;
  for (;;) {
    const accepted = [];
    let other = 0, device = 0, dropped = 0, started = performance.now();
    const lines = await tailLines(file, size, wanted);
    for (const line of lines) {
      started = await breathe(started);
      const event = eventOf(line, limits);
      if (!event) { dropped++; continue; }
      if (isDeviceLog(event) ? device < room.device : other < room.other) { accepted.push(event); if (isDeviceLog(event)) device++; else other++; }
    }
    // A window full of one origin can hide the other: read further back until the others fit or the file ends.
    // The device's own lines are searched for no further than twice the window: a file without them must not be read whole.
    if (lines.length < wanted || (other >= room.other && (device >= room.device || wanted >= every))) return { accepted, other, device, dropped };
    wanted = other >= room.other ? every : wanted * 4;
  }
}

/** The events another process added to the file between two positions, up to the last whole line. */
export async function appendedTo(file, from, to, limits) {
  const handle = await open(file, 'r');
  let chunk;
  try { chunk = Buffer.alloc(to - from); await handle.read(chunk, 0, chunk.length, from); } finally { await handle.close(); }
  const end = chunk.lastIndexOf(LINE_END) + 1;
  const events = [];
  let dropped = 0, started = performance.now();
  for (let start = 0; start < end;) {
    const stop = chunk.indexOf(LINE_END, start);
    const event = eventOf(chunk.subarray(start, stop), limits);
    start = stop + 1;
    if (event) events.push(event); else dropped++;
    started = await breathe(started);
  }
  return { events, dropped, read: end };
}
