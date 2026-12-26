import { randomUUID } from 'node:crypto';
import { open, unlink } from 'node:fs/promises';
import { errorMessages } from '../../../../../../shared/domain/errors/error-messages.mjs';
import { ownedPath, writePrivate } from '../../../../../../shared/files/paths/owned-paths.mjs';
import { rename } from '../../../../../../shared/files/content/raw-fs.mjs';
import { createPhaseClock } from '../../../../../observation/application/logs/phase-clock.mjs';
import { releaseLogStore, sessionLogStore } from '../../../../../observation/infrastructure/logs/storage/store/shared-log-stores.mjs';
import { transition } from '../../../../domain/run/run-session.mjs';

/** What a session writes down: its state on disk and its own lines in the log. */
export function createJournal({ onChange, root }) {
  async function persist(entry) {
    entry.state = { ...entry.state, sequence: (entry.state.sequence ?? 0) + 1 };
    const snapshot = JSON.stringify(entry.state);
    const sequence = entry.state.sequence;
    // One write that failed is that write's problem: the next state is written all the same.
    entry.writes = entry.writes.catch(() => {}).then(async () => {
      await writePrivate(entry.root, `receipts/state-${String(sequence).padStart(8, '0')}.json`, snapshot);
      const temporary = await ownedPath(root, `sessions/${entry.id}/state-${randomUUID()}.tmp`);
      const target = await ownedPath(root, `sessions/${entry.id}/state.json`);
      const handle = await open(temporary, 'wx', 0o600);
      try { await handle.writeFile(snapshot); await handle.sync(); await handle.close(); await rename(temporary, target); }
      catch (error) { await handle.close().catch(() => {}); throw error; }
      finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
    });
    await entry.writes;
  }

  async function setState(entry, state, extra = {}) {
    entry.state = { ...entry.state, ...extra, state: transition(entry.state.state, state), updatedAt: new Date().toISOString() };
    await persist(entry);
    // Every failure leaves its cause as an error line, so "Ver erros" always shows why it stopped.
    if (entry.state.state === 'FAILED' && !(entry.failureLogged && entry.failureLogged === entry.state.reason)) await sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id })
      .append({ channel: 'runner', severity: 'error', message: `${errorMessages[entry.state.reason] ?? errorMessages.SESSION_START_FAILED}${entry.state.reasonDetail ? ` Causa: ${entry.state.reasonDetail}` : ''}`, code: entry.state.reason ?? 'SESSION_START_FAILED', ts: entry.state.updatedAt }).catch(() => {});
    if (entry.state.state === 'STOPPED' || entry.state.state === 'FAILED') await releaseLogStore(entry.root, entry.id);
  }

  // Same state, new facts (an app delivered again while the session runs).
  async function persistExtra(entry, extra) {
    entry.state = { ...entry.state, ...extra, updatedAt: new Date().toISOString() };
    await persist(entry);
    // What changes inside a state (the app closed, its page stopped, Live Reload failed or recovered) reaches the window and the agent now, not at their next poll.
    try { onChange(entry.id); } catch { /* the window being gone does not stop the session */ }
  }

  const runnerNote = (entry, severity, code, message) => sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id }).append({ channel: 'runner', severity, code, message, ts: new Date().toISOString() }).catch(() => {});

  // Phase markers so the UI shows where a long Start is (first installs take minutes).
  async function phase(entry, code, message, severity = 'info', extra = {}) {
    void Promise.resolve(entry.onPhase?.({ code, message, severity })).catch(() => {});
    const store = sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id });
    const now = Date.now();
    try {
      // How long the previous step took, so a slow session says where the time went.
      const timing = (entry.phaseClock ??= createPhaseClock()).start(code, message, now);
      if (timing) await store.append({ channel: 'runner', severity: 'info', code: 'PHASE_TIMING', message: timing, ts: new Date(now).toISOString() });
      await store.append({ channel: 'runner', severity, code, ...(Array.isArray(message) ? { lines: message } : { message }), ...extra, ts: extra.ts ?? new Date(now).toISOString() });
    } finally { await store.close(); }
  }

  /** Closes the current step when its work ends, not when the next marker happens to come. */
  async function endPhase(entry) {
    const now = Date.now();
    const timing = entry.phaseClock?.stop(now);
    if (!timing) return;
    const store = sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id });
    try { await store.append({ channel: 'runner', severity: 'info', code: 'PHASE_TIMING', message: timing, ts: new Date(now).toISOString() }); } finally { await store.close(); }
  }

  /**
   * For a start that failed without a cause of its own: the last error a project tool wrote (its words, tagged with its source) during the step that failed.
   * Only the current step counts, so an error already fixed in an earlier step never becomes the cause.
   */
  async function stepToolCause(entry) {
    const events = await sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id, reader: true }).query({}).catch(() => []);
    const step = events.findLastIndex(event => event.channel === 'runner' && /^PHASE_/.test(event.code ?? '') && event.code !== 'PHASE_TIMING');
    const said = events.slice(step + 1).findLast(event => event.channel === 'build' && event.severity === 'error' && event.source);
    return (said?.lines?.find(line => line.trim()) ?? said?.message)?.trim().slice(0, 300);
  }

  return { persist, setState, persistExtra, runnerNote, phase, endPhase, stepToolCause };
}
