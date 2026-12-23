import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';
import { watch, constants } from 'node:fs';
import { copyFile, lstat, mkdir, realpath, readdir, rm, readFile } from 'node:fs/promises';
import { rename } from '../../../shared/files/raw-fs.mjs';
import { execFile } from '../../../shared/process/child.mjs';
import { promisify } from 'node:util';
import { randomUUID, createHash } from 'node:crypto';
import path from 'node:path';
import { inside, ownedPath } from '../../../shared/files/owned-paths.mjs';
import { requireCondition, RunnerError } from '../../../shared/domain/errors.mjs';
import { isSecretPath } from './git-sources.mjs';
import { createBranchGuard } from './branch-guard.mjs';

const exec = promisify(execFile);
const forbidden = new Set(['.env', '.env.local', '.npmrc', '.git', '.runner']);
/** Git worked in the folder while a file was being read: never leaves this module, the file is simply read again. */
const SOURCE_MOVED = new Error('source moved');
const code = value => typeof value === 'string' && /^[A-Z_]{3,64}$/.test(value) ? value : 'LIVE_SYNC_FAILED';
const hash = data => createHash('sha256').update(data).digest('hex');
function normalize(relative) {
  requireCondition(typeof relative === 'string' && !path.isAbsolute(relative) && relative.length > 0, 'LIVE_PATH_INVALID');
  const value = relative.split(path.sep).join('/');
  requireCondition(!value.startsWith('../') && !value.includes('/../') && !value.startsWith('//') && value !== '..', 'LIVE_PATH_INVALID');
  return value;
}
/** What the project's own scripts generate (Capacitor's config and plugin list, in the root or inside ios/ and android/): the build's copy wins over the checkout's, so a change to it asks for a restart instead of overwriting it. */
/** Where the project's scripts write what they generate, in the root and inside the native projects: each one's content when the session began is its baseline. */
const GENERATED_PATHS = ['capacitor.config.json', 'capacitor.config.ts', 'capacitor.plugins.json', 'ios/App/App/capacitor.config.json', 'ios/App/App/capacitor.plugins.json', 'ios/App/App/config.xml',
  'android/app/src/main/assets/capacitor.config.json', 'android/app/src/main/assets/capacitor.plugins.json'];
const generatedByBuild = relative => /(^|\/)(capacitor\.config\.(json|ts)|capacitor\.plugins\.json)$/.test(relative) || /^ios\/App\/App\/config\.xml$/.test(relative);
function excluded(relative, excludes) {
  const parts = relative.split('/');
  if (parts.some(x => forbidden.has(x)) || isSecretPath(relative)) return true;
  return excludes.some(prefix => relative === prefix || relative.startsWith(prefix.replace(/\/$/, '') + '/'));
}
async function safeTarget(sessionRoot, workspaceDir, relative) {
  return ownedPath(sessionRoot, workspaceDir + '/' + normalize(relative));
}
async function sourceFile(sourceRoot, relative) {
  const file = path.resolve(sourceRoot, relative);
  requireCondition(inside(sourceRoot, file), 'LIVE_PATH_INVALID');
  // No source is opened if a path component redirects through a symlink.
  let parent = path.dirname(file);
  while (parent !== sourceRoot) {
    try {
      const st = await lstat(parent);
      requireCondition(st.isDirectory() && !st.isSymbolicLink(), 'LIVE_SOURCE_SYMLINK');
    } catch (error) {
      // A whole directory may have been removed by the IDE. In that case the
      // staged counterpart must be deleted too.
      if (error.code !== 'ENOENT') throw error;
    }
    parent = path.dirname(parent);
  }
  return file;
}
async function cloneAtomic(source, destination, sessionRoot, beforeReplace) {
  const tmp = await ownedPath(sessionRoot, path.relative(sessionRoot, destination) + '.live-' + randomUUID());
  try {
    if (process.platform === 'darwin') {
      await exec(await resolveBinary('cp'), ['-c', source, tmp], { env: { PATH: process.env.PATH ?? '', HOME: sessionRoot },
        timeout: 120000, maxBuffer: 1024 });
    } else {
      await copyFile(source, tmp, constants.COPYFILE_FICLONE);
    }
    await beforeReplace();
    await rename(tmp, destination);
  } finally { await rm(tmp, { force: true }); }
}
export async function startLiveSync({ sourceRoot, sessionRoot, workspace, workspaceDir = 'workspaces/' + workspace, excludes = [],
  debounceMs = 150, onChange = async () => {}, onIssue = async () => {}, transform,
  initialPaths = [], expectedGit = null,
  readOnlyOverrides = ['angular.json', 'package-lock.json', 'package.json', 'capacitor.config.ts', 'capacitor.config.json'] }) {
  requireCondition(Number.isInteger(debounceMs) && debounceMs >= 40 && debounceMs <= 5000, 'LIVE_DEBOUNCE_INVALID');
  const source = await realpath(sourceRoot);
  const _targetRoot = await ownedPath(sessionRoot, workspaceDir, { existing: true });
  const pending = new Map();
  /** What was last applied from each source file: the same source content is never applied again, because applying (the clone and the reads) is itself what the file system reports back as a change. */
  const applied = new Map();
  const knownByDirectory = new Map();
  const startedAt = Date.now();
  /** The workspace copy as the Runner last wrote it: a different copy later was rewritten by the project's own steps. */
  const writtenHashes = new Map();
  /** What the project's steps rewrote in the workspace (an environment file filled from the variables, a package.json they touched) is theirs, not an edit by the person, and the folder's copy never replaces it. */
  async function rewrittenBySetup(relative) {
    try {
      const target = await safeTarget(sessionRoot, workspaceDir, relative);
      const info = await lstat(target);
      if (!info.isFile()) return false;
      const written = writtenHashes.get(relative);
      return written === undefined ? info.mtimeMs > startedAt : hash(await readFile(target)) !== written;
    } catch { return false; }
  }
  /** What each file that only a restart applies held in the source when the session began: edits the folder already had then are not changes, and neither is an event that leaves the content as it was. */
  const restartBaseline = new Map();
  const contentHash = async relative => { try { return hash(await readFile(await sourceFile(source, relative))); } catch { return null; } };
  for (const relative of new Set([...readOnlyOverrides, ...GENERATED_PATHS])) restartBaseline.set(relative, await contentHash(relative));
  function remember(relative) {
    const parent = path.posix.dirname(relative), basename = path.posix.basename(relative);
    if (!knownByDirectory.has(parent)) knownByDirectory.set(parent, new Set());
    knownByDirectory.get(parent).add(basename);
  }
  function forget(relative) {
    knownByDirectory.get(path.posix.dirname(relative))?.delete(path.posix.basename(relative));
    for (const dirname of [...knownByDirectory.keys()]) {
      if (dirname === relative || dirname.startsWith(relative + '/')) knownByDirectory.delete(dirname);
    }
  }
  for (const relative of initialPaths) {
    if (!excluded(relative, excludes)) remember(relative);
  }
  const guard = expectedGit ? await createBranchGuard({ root: source, expected: expectedGit }) : null;
  let stopped = false, stopping = false, quarantined = false, busy = Promise.resolve(), timer, watcher;
  const state = { status: 'ACTIVE', applied: 0, removed: 0, rejected: 0, restartRequired: 0, failed: 0, pending: 0,
    lastChangedPath: null, lastSourceHash: null, lastDestHash: null };
  async function issue(error, relative) {
    state.failed++; state.status = 'DEGRADED';
    await onIssue({ eventCode: code(error?.code), relative });
  }
  /** Asked right before anything changes in the session: what was read from the folder while Git worked in it may already be another branch's. */
  async function stillSameSource() {
    if (guard && !await guard.untouched()) throw SOURCE_MOVED;
  }
  /** Whether the folder is still on the session's branch; when it is not, the sync ends here and says so once. */
  async function onSessionBranch() {
    if (quarantined) return false;
    const answer = guard ? await guard.confirm(() => stopping) : 'same';
    if (answer !== 'changed') return answer === 'same';
    pending.clear(); state.pending = 0; quarantined = true;
    state.status = 'SOURCE_BRANCH_CHANGED';
    await onIssue({ eventCode: 'LIVE_SOURCE_BRANCH_CHANGED' });
    return false;
  }
  /** Applies a file of the session's branch; if Git moved the folder meanwhile, looks at the branch again and starts over. */
  async function applyFromBranch(relative) {
    while (await onSessionBranch()) {
      try { return await apply(relative); }
      catch (error) { if (error !== SOURCE_MOVED) throw error; }
    }
  }
  async function apply(relative) {
    if (stopped) return;
    relative = normalize(relative);
    if (excluded(relative, excludes)) return;
    if (!generatedByBuild(relative) && await rewrittenBySetup(relative)) return;
    if (readOnlyOverrides.includes(relative) || generatedByBuild(relative)) {
      if (restartBaseline.has(relative) && restartBaseline.get(relative) === await contentHash(relative)) return;
      await stillSameSource();
      state.restartRequired++;
      await onIssue({ eventCode: 'LIVE_RESTART_REQUIRED', relative });
      return;
    }
    const sourcePath = await sourceFile(source, relative);
    let dest = await safeTarget(sessionRoot, workspaceDir, relative);
    let info;
    try { info = await lstat(sourcePath); }
    catch (error) {
      if (error.code !== 'ENOENT') throw error;
      await stillSameSource();
      await rm(dest, { force: true, recursive: true });
      for (const key of applied.keys()) if (key === relative || key.startsWith(`${relative}/`)) applied.delete(key);
      forget(relative);
      state.removed++; state.lastChangedPath = relative;
      await onChange({ workspace, relative, kind: 'removed' });
      return;
    }
    if (info.isSymbolicLink() || (info.isFile() && info.nlink !== 1)) {
      state.rejected++; throw new RunnerError('LIVE_SOURCE_SYMLINK');
    }
    if (info.isDirectory()) {
      await safeTarget(sessionRoot, workspaceDir, relative);
      await mkdir(dest, { recursive: true, mode: 0o700 });
      await safeTarget(sessionRoot, workspaceDir, relative);
      for (const child of await readdir(sourcePath)) {
        const rel = relative + '/' + child;
        if (!excluded(rel, excludes)) await apply(rel);
      }
      return;
    }
    requireCondition(info.isFile(), 'LIVE_SOURCE_TYPE_UNSUPPORTED');
    await mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
    // Important: do not let an existing symlink or hardlink redirect a replace.
    await safeTarget(sessionRoot, workspaceDir, relative);
    const override = await transform?.(relative, sourcePath);
    if (override?.restartRequired) {
      await stillSameSource();
      state.restartRequired++;
      await onIssue({ eventCode: 'LIVE_RESTART_REQUIRED', relative });
      return;
    }
    const sourceHash = hash(await readFile(sourcePath));
    const appliedKey = `${sourceHash}|${override ? hash(JSON.stringify(override)) : ''}`;
    if (applied.get(relative) === appliedKey) return;
    if (override?.target) {
      requireCondition(typeof override.target === 'string', 'LIVE_DESTINATION_UNSAFE');
      if (override.includeSource) await cloneAtomic(sourcePath, dest, sessionRoot, stillSameSource);
      dest = await safeTarget(sessionRoot, workspaceDir, override.target);
      await mkdir(path.dirname(dest), { recursive: true, mode: 0o700 });
      await safeTarget(sessionRoot, workspaceDir, override.target);
    }
    if (override && typeof override.content === 'string') {
      const tmp = await ownedPath(sessionRoot, path.relative(sessionRoot, dest) + '.live-' + randomUUID());
      try {
        await import('node:fs/promises').then(fs => fs.writeFile(tmp, override.content, { mode: 0o600 }));
        await stillSameSource();
        await rename(tmp, dest);
      } finally { await rm(tmp, { force: true }); }
    } else {
      await cloneAtomic(sourcePath, dest, sessionRoot, stillSameSource);
    }
    const after = await lstat(dest);
    requireCondition(after.isFile() && after.nlink === 1 && !after.isSymbolicLink(), 'LIVE_DESTINATION_UNSAFE');
    const sourceData = await readFile(sourcePath); const destData = await readFile(dest);
    state.lastSourceHash = hash(sourceData); state.lastDestHash = hash(destData);
    if (!override) requireCondition(state.lastSourceHash === state.lastDestHash, 'LIVE_HASH_MISMATCH');
    applied.set(relative, appliedKey);
    if (!override?.target) writtenHashes.set(relative, state.lastDestHash);
    remember(relative);
    state.applied++; state.lastChangedPath = relative;
    await onChange({ workspace, relative, kind: 'updated', sourceHash: state.lastSourceHash, destHash: state.lastDestHash });
  }
  async function reconcileDirectory(relative) {
    if (relative === '.' || excluded(relative, excludes)) return;
    const directory = await sourceFile(source, relative + '/_runner_guard_');
    let names = new Set();
    try { names = new Set(await readdir(path.dirname(directory))); }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    const known = knownByDirectory.get(relative);
    for (const previous of [...(known ?? [])]) {
      if (!names.has(previous)) await applyFromBranch(relative + '/' + previous);
    }
    for (const name of names) {
      const child = relative + '/' + name;
      if (!excluded(child, excludes) && !known?.has(name)) await applyFromBranch(child);
    }
  }
  async function flush() {
    if (stopped || !await onSessionBranch()) return;
    const changed = [...pending.entries()];
    pending.clear(); state.pending = 0;
    const parents = new Set();
    for (const [item, event] of changed) {
      try { await applyFromBranch(item); } catch (error) { await issue(error, item); }
      if (event.kind === 'rename') parents.add(path.posix.dirname(item));
    }
    for (const parent of parents) {
      try { await reconcileDirectory(parent); } catch (error) { await issue(error, parent); }
    }
  }
  function schedule() {
    clearTimeout(timer);
    timer = setTimeout(() => { busy = busy.then(flush).catch(error => issue(error)); }, debounceMs);
  }
  try {
    watcher = watch(source, { recursive: true, persistent: false }, (eventType, filename) => {
      if (stopped || quarantined || !filename) return;
      try {
        const relative = normalize(String(filename));
        if (excluded(relative, excludes)) return;
        pending.set(relative, { kind: eventType, timestamp: Date.now() }); state.pending = pending.size;
        requireCondition(pending.size < 10000, 'LIVE_QUEUE_OVERFLOW');
        schedule();
      } catch (error) { void issue(error); }
    });
    watcher.on('error', error => { void issue(error); });
  } catch (_error) {
    state.status = 'NOT_ATTACHED';
    throw new RunnerError('LIVE_WATCH_NOT_ATTACHED');
  }
  // FSEvents registration is asynchronous on macOS. Do not report ACTIVE
  // before the underlying watcher has had an event-loop turn to attach.
  await new Promise(resolve => setTimeout(resolve, 120));
  return {
    state,
    async reconcile(relative) {
      requireCondition(!stopped, 'LIVE_WATCH_STOPPED');
      busy = busy.then(() => applyFromBranch(relative));
      return busy;
    },
    async flush() {
      clearTimeout(timer);
      busy = busy.then(flush);
      return busy;
    },
    async stop() {
      clearTimeout(timer);
      stopping = true;
      // Flush queued changes before stopping; process only existing session files.
      try { if (!stopped) await this.flush(); }
      catch (error) { await issue(error); }
      finally { stopped = true; watcher.close(); }
      state.status = 'STOPPED';
    },
  };
}
