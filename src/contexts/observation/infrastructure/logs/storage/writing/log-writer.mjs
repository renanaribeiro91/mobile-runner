import { open, unlink } from 'node:fs/promises';
import { ownedPath } from '../../../../../../shared/files/paths/owned-paths.mjs';
import { rename } from '../../../../../../shared/files/content/raw-fs.mjs';

/** Appends lines to the session's log; at the size budget the file becomes the previous one and a new one starts. */
export function createLogWriter(sessionRoot) {
  let handle, file, size = 0;

  async function start() {
    handle = await open(file, 'a', 0o600);
    await handle.chmod(0o600);
    size = (await handle.stat()).size;
  }

  async function rotate() {
    await handle.sync();
    await close();
    const previous = await ownedPath(sessionRoot, 'events.previous.jsonl');
    await unlink(previous).catch(error => { if (error.code !== 'ENOENT') throw error; });
    await rename(file, previous);
    await start();
  }

  /** Writes the line and says how big the file was before and is after it. */
  async function write(line, bytes, maxBytes) {
    // The path is checked when the file is opened; every later line goes to that handle, so checking it again would protect nothing.
    if (!handle) { file = await ownedPath(sessionRoot, 'events.jsonl'); await start(); }
    const before = size;
    if (size + bytes > maxBytes) await rotate();
    await handle.writeFile(line);
    size += bytes;
    return { before, after: size };
  }

  async function close() {
    const current = handle;
    handle = undefined;
    await current?.close();
  }

  return { write, close, sync: () => handle?.sync(), writing: () => handle !== undefined };
}
