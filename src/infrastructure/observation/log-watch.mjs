import { watch as fsWatch } from 'node:fs';
import path from 'node:path';

const SESSION_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Tells (`onChange(sessionId)`) when the log file of a session in `sessionsDir` changes, whoever writes it: a session started by the CLI is written by
 * another process, so the core's own appends never announce it. The file system says it, with no clock. `owned(sessionId)` is true for a session this
 * process writes itself (its appends already announce), so those are skipped.
 * @param {{ sessionsDir: string, onChange: (sessionId: string) => void, owned?: (sessionId: string) => boolean, watchImpl?: typeof fsWatch }} options
 * @returns {() => void} the way to stop watching
 */
export function watchSessionLogs({ sessionsDir, onChange, owned = () => false, watchImpl = fsWatch }) {
  try {
    const handle = watchImpl(sessionsDir, { recursive: true, persistent: false }, (_event, name) => {
      const [sessionId, file] = String(name ?? '').split(path.sep);
      if (file !== 'events.jsonl' || !SESSION_ID.test(sessionId ?? '') || owned(sessionId)) return;
      onChange(sessionId);
    });
    handle.on('error', () => {});
    return () => handle.close();
  } catch { return () => {}; /* a folder that cannot be watched leaves the slow cover clock of the window */ }
}
