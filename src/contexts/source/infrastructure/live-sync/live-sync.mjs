import { watch } from 'node:fs';
import { realpath } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { createBranchGuard } from '../git/working-copy/branch-guard.mjs';
import { createLiveCopy } from './live-copy.mjs';
import { excludedFrom, projectPath } from './live-sync-rules.mjs';
import { WATCH_ATTACH_MS, MAX_QUEUED, SOURCE_MOVED } from './live-sync.constants.mjs';
import { createWorkQueue } from '../../../../shared/process/execution/child/work-queue.mjs';

const codeOf = value => typeof value === 'string' && /^[A-Z_]{3,64}$/.test(value) ? value : 'LIVE_SYNC_FAILED';

/** Edits in the person's folder reach the session's copy, for as long as the folder stays on the branch the session began with. */
export async function startLiveSync({ sourceRoot, sessionRoot, workspaceDir, excludes = [], debounceMs = 150, expectedGit = null, onChange = async () => {}, onIssue = async () => {}, guardFor = createBranchGuard, watchFolder = watch }) {
  requireCondition(Number.isInteger(debounceMs) && debounceMs >= 40 && debounceMs <= 5000, 'LIVE_DEBOUNCE_INVALID');
  const source = await realpath(sourceRoot), excluded = excludedFrom(excludes);
  const state = { status: 'ACTIVE' };
  const pending = new Map();
  let guard = null, stopped = false, stopping = false, quarantined = false, timer;
  /** One change to the session's copy at a time; one that failed is its caller's problem and never blocks the next. */
  const { run: inTurn } = createWorkQueue();

  const copy = await createLiveCopy({ source, sessionRoot, workspaceDir, excluded, onChange,
    // What was read from the folder while Git worked in it may already be another branch's.
    beforeWrite: async () => { if (guard && !await guard.untouched()) throw SOURCE_MOVED; },
    onRestartNeeded: relative => onIssue({ eventCode: 'LIVE_RESTART_REQUIRED', relative }) });
  if (expectedGit) guard = await guardFor({ root: source, expected: expectedGit });

  async function issue(error, relative) {
    state.status = 'DEGRADED';
    await onIssue({ eventCode: codeOf(error?.code), relative });
  }

  /** Whether the folder is still on the session's branch; when it is not, the sync ends here and says so once. */
  async function onSessionBranch() {
    if (quarantined) return false;
    const answer = guard ? await guard.confirm(() => stopping) : 'same';
    if (answer !== 'changed') return answer === 'same';
    pending.clear();
    quarantined = true;
    state.status = 'SOURCE_BRANCH_CHANGED';
    await onIssue({ eventCode: 'LIVE_SOURCE_BRANCH_CHANGED' });
    return false;
  }

  /** Applies a file of the session's branch; if Git moved the folder meanwhile, looks at the branch again and starts over. */
  async function applyFromBranch(relative) {
    while (await onSessionBranch()) {
      if (stopped) return;
      try { return await copy.apply(relative); }
      catch (error) { if (error !== SOURCE_MOVED) throw error; }
    }
  }

  /** The system may tell late of a link older than the session; only one made or changed during it is a problem. */
  async function applyNoticed(relative) {
    if (!await copy.linkedBefore(relative)) await applyFromBranch(relative);
  }

  async function applyPending() {
    if (stopped || !await onSessionBranch()) return;
    const changed = [...pending];
    pending.clear();
    for (const [relative] of changed) await applyNoticed(relative).catch(error => issue(error, relative));
    const folders = new Set(changed.filter(([, kind]) => kind === 'rename').map(([relative]) => path.posix.dirname(relative)));
    for (const folder of folders) {
      try { for (const relative of await copy.changedIn(folder)) await applyNoticed(relative); }
      catch (error) { await issue(error, folder); }
    }
  }

  function noticed(kind, filename) {
    if (stopped || quarantined || !filename) return;
    try {
      const relative = projectPath(String(filename));
      if (excluded(relative)) return;
      pending.set(relative, kind);
      requireCondition(pending.size < MAX_QUEUED, 'LIVE_QUEUE_OVERFLOW');
      clearTimeout(timer);
      timer = setTimeout(() => { inTurn(applyPending).catch(error => issue(error)); }, debounceMs);
    } catch (error) { void issue(error); }
  }

  let watcher;
  try { watcher = watchFolder(source, { recursive: true, persistent: false }, noticed); }
  catch { throw new RunnerError('LIVE_WATCH_NOT_ATTACHED'); }
  watcher.on('error', error => { void issue(error); });
  // FSEvents registration is asynchronous on macOS: the watcher needs a moment to attach before the sync can say it is active.
  await new Promise(resolve => setTimeout(resolve, WATCH_ATTACH_MS));

  function flush() {
    clearTimeout(timer);
    return inTurn(applyPending);
  }

  return {
    state,
    flush,
    async reconcile(relative) {
      requireCondition(!stopped, 'LIVE_WATCH_STOPPED');
      return inTurn(() => applyFromBranch(relative));
    },
    /** What was already saved is applied before the sync ends. */
    async stop() {
      clearTimeout(timer);
      stopping = true;
      try { if (!stopped) await flush(); }
      catch (error) { await issue(error); }
      finally { stopped = true; watcher.close(); }
      state.status = 'STOPPED';
    },
  };
}
