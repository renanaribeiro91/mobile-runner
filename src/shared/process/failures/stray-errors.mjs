// @ts-check
import { appendFileSync, renameSync, statSync } from 'node:fs';
import path from 'node:path';
import { sanitizeLogEvent } from '../../text/sanitize.mjs';

export const STRAY_ERRORS_FILE = 'erros-inesperados.log';
const MAX_BYTES = 512 * 1024;
const REPEAT_MS = 60_000;

/**
 * Writes down an error nobody was waiting for (a connection that drops, a timer that fails), so it is found and corrected.
 * Synchronous on purpose: the process may be about to end. One line of a repeated error per minute; the file keeps one previous copy.
 * @param {{ root: string, origin: string, now?: () => number }} options
 */
export function createStrayErrorLog({ root, origin, now = Date.now }) {
  const file = path.join(root, STRAY_ERRORS_FILE);
  /** @type {Map<string, number>} */
  const seen = new Map();
  return (/** @type {unknown} */ error) => {
    try {
      const { message } = sanitizeLogEvent({ message: error instanceof Error ? error.stack ?? error.message : String(error) });
      const at = now();
      if (at - (seen.get(message) ?? -Infinity) < REPEAT_MS) return;
      if (seen.size >= 100) seen.clear();
      seen.set(message, at);
      if ((statSync(file, { throwIfNoEntry: false })?.size ?? 0) > MAX_BYTES) renameSync(file, `${file}.1`);
      appendFileSync(file, `${new Date(at).toISOString()} [${origin}] ${message}\n`, { mode: 0o600 });
    } catch { /* a full disk must not turn the record into a second failure */ }
  };
}

/** One failure outside any request must not end the process and every session in it: Node's own answer is to exit. @param {(error: unknown) => void} handle */
export function onStrayError(handle, target = process) {
  target.on('uncaughtException', handle);
  target.on('unhandledRejection', handle);
}
