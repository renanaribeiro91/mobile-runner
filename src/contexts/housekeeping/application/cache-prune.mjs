// @ts-check
import { lstat, readFile, readdir, readlink, rename, rm, removeTree, stat } from '../../../shared/files/raw-fs.mjs';
import { randomUUID } from 'node:crypto';
import path from 'node:path';
import { dataDir } from '../../../shared/files/paths.mjs';
import { releaseLogStore } from '../../observation/infrastructure/logs/log-store.mjs';
import { ownedPath, inside } from '../../../shared/files/owned-paths.mjs';
import { listSessions, sessionIsGone, verifySession } from '../../sessions/application/session.mjs';
import { TERMINAL_STATES, hasEnded, holdsCleaning, isUncertain } from '../../../shared/domain/session-states.mjs';
import { sweepPrevious } from '../../updates/application/updates.mjs';
import { sizeOf } from '../../../shared/files/disk-size.mjs';
import { releaseToolchainLock, sweepToolchainLeftovers, takeToolchainLock } from '../../../shared/files/toolchain-locks.mjs';
import { JDK_MAJORS } from '../../toolchain/infrastructure/toolchains.mjs';
import { hasUnsavedWork } from '../../source/infrastructure/git-sources.mjs';
import { listRegisteredIds, listWorkingCopies, removeWorkingCopy } from '../../projects/application/catalog.mjs';
import { runnerAvds } from '../../devices/infrastructure/android/avd.mjs';
import { shareIdenticalFiles } from '../../source/infrastructure/share-identical-files.mjs';

// Rebuildable per-session outputs; state, receipts, events, artifacts and reports are evidence and stay.
const SESSION_OUTPUTS = ['workspace', 'workspaces', 'tool-home', 'tmp'];

/** Dependency cache keys a live session links into (workspace node_modules symlinks into dataDir/deps). */
async function referencedDependencyKeys(root, sessionRoot) {
  const keys = new Set(), deps = path.join(root, 'deps');
  for (const output of ['workspace', 'workspaces']) {
    const pending = [path.join(sessionRoot, output)];
    for (let depth = 0; pending.length && depth < 4; depth++) {
      for (const directory of pending.splice(0)) {
        for (const name of await readdir(directory).catch(() => [])) {
          const entry = path.join(directory, name), stat = await lstat(entry).catch(() => null);
          if (stat?.isSymbolicLink()) {
            const target = path.resolve(directory, await readlink(entry));
            if (inside(deps, target)) keys.add(path.relative(deps, target).split(path.sep)[0]);
          } else if (stat?.isDirectory() && name !== 'node_modules') pending.push(entry);
        }
      }
    }
  }
  return keys;
}

/**
 * Complete caches go only under the same `deps/.lock` an install or a reuse holds while it links, so a cache is
 * never removed from under a session that is taking it. A busy lock skips the whole pass; sessions are read
 * after the lock is held, so one that linked a moment ago is seen. The lock is held only to pick and rename a victim
 * to `<key>.tmp-*`; the slow delete runs after it is released, so a starting session never waits on disk removal.
 */
async function pruneDependencies(root, result, { includeDependencies, cutoff, dryRun }) {
  const depsRoot = await ownedPath(root, 'deps', { existing: true }).catch(() => null);
  if (!depsRoot) return;
  let handle;
  const doomed = [];
  if (!dryRun) {
    try { handle = await takeToolchainLock(await ownedPath(root, 'deps/.lock')); }
    catch (error) { if (error.code === 'RUNNER_BUSY') return; throw error; }
  }
  try {
    const sessions = await listSessions(root), referenced = new Set();
    for (const session of sessions) {
      if (TERMINAL_STATES.has(session.state)) continue;
      for (const key of await referencedDependencyKeys(root, await ownedPath(root, `sessions/${session.id}`, { existing: true }))) referenced.add(key);
    }
    // A session still starting may be about to link a cache it has not linked yet: complete caches wait for it.
    const starting = sessions.some(session => ['READY', 'STARTING'].includes(session.state));
    if (starting) includeDependencies = false;
    const chosen = [];
    for (const name of await readdir(depsRoot)) {
      // Interrupted installs (`<key>.tmp-*`) and the failure logs older versions left beside them are always garbage; complete caches only on request or by age, and when unreferenced.
      const interrupted = /\.tmp-|\.log$/.test(name), key = name.split('.')[0];
      if (name.startsWith('.') || referenced.has(key)) continue;
      if (!(interrupted || includeDependencies || !starting && await unusedSince(path.join(depsRoot, name, '.complete'), cutoff))) continue;
      chosen.push({ interrupted, key, target: await ownedPath(depsRoot, name, { existing: true }) });
    }
    // Each cache is measured at once: one by one, a dozen of them took most of a minute.
    const sizes = await Promise.all(chosen.map(({ target }) => sizeOf(target)));
    for (const [index, { interrupted, key, target }] of chosen.entries()) {
      const bytes = sizes[index];
      result.bytesFreed += bytes; result.dependencyBytes += bytes;
      result.dependencyCachesPruned++;
      if (dryRun) continue;
      const removed = interrupted ? target : await ownedPath(depsRoot, `${key}.tmp-${randomUUID()}`);
      if (!interrupted) await rename(target, removed);
      doomed.push(removed);
    }
  } finally { if (handle) await releaseToolchainLock(handle, await ownedPath(root, 'deps/.lock')); }
  for (const target of doomed) await removeTree(target);
}

// Folders the Runner creates and can rebuild or download again; each group is cleared as a whole, and only with no session running.
const FOLDER_GROUPS = {
  installerCaches: ['npm-cache', 'yarn-cache', 'yarn-berry', 'pnpm-store', 'pnpm-cache'],
  gitCache: ['git-cache'],
  nodeRuntimes: ['runtimes'],
  androidSdk: ['toolchains/android-sdk'],
  jdks: JDK_MAJORS.map(major => `toolchains/jdk-${major}`),
  iosTools: ['toolchains/cocoapods', 'toolchains/wda'],
  evidence: ['evidence', 'recordings'],
};
// Something written in the last hour may still be in use; a stray folder is one nobody touched for a while.
const STRAY_AGE_MS = 60 * 60 * 1000;
const DAY_MS = 24 * 60 * 60 * 1000;
const sum = values => values.reduce((total, value) => total + value, 0);

async function folderBytes(root, folders) { return sum(await Promise.all(folders.map(folder => sizeOf(path.join(root, folder))))); }

async function pruneFolders(root, id, folders, { dryRun, busy, held = false }, /** @type {any} */ result) {
  const sizes = await Promise.all(folders.map(folder => sizeOf(path.join(root, folder))));
  /** @type {{ bytes: number, freed: number, blocked?: string }} */
  const entry = result.groups[id] = { bytes: sum(sizes), freed: 0 };
  if (!entry.bytes) return;
  if (busy) { entry.blocked = 'live-session'; return; }
  if (held) { entry.blocked = 'in-use'; return; }
  for (const [index, folder] of folders.entries()) {
    if (!sizes[index]) continue;
    if (dryRun) { entry.freed += sizes[index]; continue; }
    const target = await ownedPath(root, folder, { existing: true });
    try { await removeTree(target); entry.freed += sizes[index]; }
    catch (error) { entry.freed += sizes[index] - await sizeOf(target); result.failed.push({ group: id, name: folder, code: error.code ?? 'UNKNOWN' }); }
  }
  result.bytesFreed += entry.freed;
}

/**
 * Frees rebuildable Runner data inside dataDir only, for the chosen `groups` (default: the copies of stopped sessions). Live sessions and their dependency caches are never touched.
 * Result: `groups[id] = { bytes, freed }` (`bytes` is what the group holds, measured only with `dryRun`; `freed` is what went, or would go) and `failed` with the system's error code for what could not be removed.
 * With `dryRun` nothing is removed, and every group asked for is measured.
 * `working` says whether an app install or a tool install is running: it holds the toolchain groups like a running session does.
 * `removeRecords` deletes the chosen sessions (default: `removeSessions`); the core passes the one that also settles what it holds in memory.
 * `androidEmulator` is the virtual device the Runner created, outside dataDir (`avds` lists it); it and the Android SDK stay while an emulator runs.
 * @param {{ root?: string, groups?: string[], maxAgeDays?: number | null, dryRun?: boolean, probes?: any, verify?: typeof verifySession, working?: () => Promise<boolean> | boolean, removeRecords?: (ids: string[]) => Promise<{ removed: string[] }>, avds?: () => ReturnType<typeof runnerAvds> }} [options]
 */
export async function pruneCache({ root = dataDir, groups, maxAgeDays = null, dryRun = false, probes, verify = verifySession, working = () => false, removeRecords = ids => removeSessions({ root, sessionIds: ids, verify }), avds = () => runnerAvds() } = {}) {
  const cutoff = maxAgeDays === null ? null : Date.now() - maxAgeDays * 86400000;
  const wanted = id => selected.has(id), selected = new Set(groups ?? ['sessions']);
  // A session the Runner could not confirm stopped is read again first: when nothing of it runs, its copy is cleaned like any ended one.
  const sessions = await Promise.all((await listSessions(root)).map(async session => {
    if (!isUncertain(session) || !(await sessionIsGone(root, session, probes).catch(() => false))) return session;
    if (!dryRun) await verify(root, session.id, probes).catch(() => {});
    return { ...session, state: session.state === 'STOP_FAILED' ? 'STOPPED' : session.state, reason: 'PROCESS_EXITED' };
  }));
  const result = { installing: false, sessionsPruned: 0, dependencyCachesPruned: 0, artifactsPruned: 0, bytesFreed: 0, skippedLive: 0, skippedUncertain: 0, groups: /** @type {Record<string, { bytes: number, freed: number, blocked?: string }>} */ ({}), kept: /** @type {{ group: string, repositoryId: string, reason: 'LIVE' | 'UNSAVED' }[]} */ ([]), failed: /** @type {{ group: string, name: string, code: string }[]} */ ([]),
    blockedBy: sessions.filter(holdsCleaning).map(({ id, repositoryId, state, platform }) => ({ id, repositoryId, state, platform, uncertain: isUncertain({ state, reason: sessions.find(item => item.id === id)?.reason }) })) };
  const installing = Boolean(await working());
  result.installing = installing;
  const busy = result.blockedBy.length > 0 || installing;
  const tasks = [];
  /** @type {Map<string, number>} */
  const outputsFreed = new Map();
  const sessionsTask = wanted('sessions') ? (async () => {
    const outputs = { bytes: 0, freed: 0 };
    for (const session of sessions) {
      const uncertain = isUncertain(session), ended = TERMINAL_STATES.has(session.state), certain = !uncertain;
      if (!ended && !uncertain) result.skippedLive++; else if (uncertain) result.skippedUncertain++;
      if (!(ended && certain)) continue;
      const sessionRoot = await ownedPath(root, `sessions/${session.id}`, { existing: true });
      let pruned = false;
      for (const name of SESSION_OUTPUTS) {
        const bytes = await sizeOf(path.join(sessionRoot, name));
        if (!bytes) continue;
        outputs.bytes += bytes;
        if (!dryRun) await removeTree(await ownedPath(sessionRoot, name, { existing: true }));
        outputs.freed += bytes; result.bytesFreed += bytes; pruned = true;
        outputsFreed.set(session.id, (outputsFreed.get(session.id) ?? 0) + bytes);
      }
      if (pruned) result.sessionsPruned++;
    }
    result.groups.sessions = outputs;
  })() : null;
  if (sessionsTask) tasks.push(sessionsTask);
  // After the copies of the same sessions went (or were counted), so the bytes are not counted twice.
  if (wanted('sessionRecords')) tasks.push((async () => {
    await sessionsTask;
    const candidates = sessions.filter(session => TERMINAL_STATES.has(session.state) || isUncertain(session));
    const sizes = await Promise.all(candidates.map(async session => Math.max(0, await sizeOf(path.join(root, 'sessions', session.id)) - (dryRun ? outputsFreed.get(session.id) ?? 0 : 0))));
    const group = result.groups.sessionRecords = { bytes: Math.max(0, await sizeOf(path.join(root, 'sessions')) - (dryRun ? sum([...outputsFreed.values()]) : 0)), freed: sum(candidates.map((session, index) => hasEnded(session) ? sizes[index] : 0)) };
    if (dryRun) return;
    const { removed } = await removeRecords(candidates.map(session => session.id));
    group.freed = sum(candidates.map((session, index) => removed.includes(session.id) ? sizes[index] : 0));
    result.bytesFreed += group.freed;
  })());
  if (wanted('dependencies') || cutoff !== null || groups === undefined) tasks.push((async () => {
    const pruned = { bytesFreed: 0, dependencyBytes: 0, dependencyCachesPruned: 0 };
    const [bytes] = await Promise.all([dryRun && wanted('dependencies') ? sizeOf(path.join(root, 'deps')) : 0, pruneDependencies(root, pruned, { includeDependencies: wanted('dependencies'), cutoff, dryRun })]);
    result.bytesFreed += pruned.bytesFreed; result.dependencyCachesPruned = pruned.dependencyCachesPruned;
    if (wanted('dependencies')) result.groups.dependencies = { bytes, freed: pruned.dependencyBytes };
  })());
  if (wanted('artifacts') || cutoff !== null) tasks.push((async () => {
    // While a session runs, an app built in the last day may belong to an install in progress: it waits; the session's own app always stays.
    const running = new Set(sessions.filter(session => !hasEnded(session)).map(session => session.id));
    const pruned = { bytesFreed: 0, artifactBytes: 0, artifactsPruned: 0 };
    const [bytes] = await Promise.all([dryRun && wanted('artifacts') ? folderBytes(root, ['artifacts', 'build-cache']) : 0, pruneArtifacts(root, pruned, wanted('artifacts') ? (running.size ? Date.now() - DAY_MS : null) : cutoff, dryRun, running)]);
    result.bytesFreed += pruned.bytesFreed; result.artifactsPruned = pruned.artifactsPruned;
    if (wanted('artifacts')) result.groups.artifacts = { bytes, freed: pruned.artifactBytes };
  })());
  const emulators = wanted('androidSdk') || wanted('androidEmulator') ? await avds().catch(() => []) : [];
  const emulatorRunning = emulators.some(avd => avd.running);
  for (const [id, folders] of Object.entries(FOLDER_GROUPS)) if (wanted(id)) tasks.push(pruneFolders(root, id, folders, { dryRun, busy, held: id === 'androidSdk' && emulatorRunning }, result));
  if (wanted('androidEmulator')) tasks.push((async () => {
    const sizes = await Promise.all(emulators.map(avd => Promise.all(avd.paths.map(item => sizeOf(item))).then(sum)));
    /** @type {{ bytes: number, freed: number, blocked?: string }} */
    const group = result.groups.androidEmulator = { bytes: sum(sizes), freed: 0 };
    if (!group.bytes) return;
    if (busy) { group.blocked = 'live-session'; return; }
    if (emulatorRunning) { group.blocked = 'in-use'; return; }
    for (const [index, avd] of emulators.entries()) {
      if (dryRun) { group.freed += sizes[index]; continue; }
      try { for (const item of avd.paths) await removeTree(item); group.freed += sizes[index]; }
      catch (error) { group.freed += sizes[index] - sum(await Promise.all(avd.paths.map(item => sizeOf(item)))); result.failed.push({ group: 'androidEmulator', name: avd.name, code: error.code ?? 'UNKNOWN' }); }
    }
    result.bytesFreed += group.freed;
  })());
  if (wanted('oldVersions')) tasks.push((async () => {
    const swept = await sweepPrevious({ root, dryRun, minAgeMs: 60000 });
    result.groups.oldVersions = { bytes: swept.bytes + swept.leftBytes, freed: swept.bytes }; result.bytesFreed += swept.bytes;
    result.failed.push(...swept.left.map(item => ({ group: 'oldVersions', ...item })));
  })());
  if (wanted('workingCopies')) tasks.push((async () => {
    const live = new Set(sessions.filter(session => !hasEnded(session)).flatMap(session => [session.repositoryId, ...(session.links ?? []).map(link => link.repositoryId)]));
    const copies = await listWorkingCopies(root), sizes = await Promise.all(copies.map(entry => sizeOf(path.join(root, 'working-copies', entry.id))));
    const group = result.groups.workingCopies = { bytes: sum(sizes), freed: 0 };
    for (const [index, entry] of copies.entries()) {
      const size = sizes[index];
      if (live.has(entry.id)) { result.kept.push({ group: 'workingCopies', repositoryId: entry.id, reason: 'LIVE' }); continue; }
      if (await hasUnsavedWork(entry.workingCopy).catch(() => true)) { result.kept.push({ group: 'workingCopies', repositoryId: entry.id, reason: 'UNSAVED' }); continue; }
      if (dryRun) { group.freed += size; continue; }
      try { await removeWorkingCopy(entry.id, root); group.freed += size; }
      catch (error) { result.failed.push({ group: 'workingCopies', name: `working-copies/${entry.id}`, code: error.code ?? 'UNKNOWN' }); }
    }
    result.bytesFreed += group.freed;
  })());
  await Promise.all(tasks);
  return result;
}

/** The dependency caches of the same project differ by a few packages: what they hold in common is stored once, oldest cache first. @param {string} root */
export async function shareDependencyFiles(root) {
  const depsRoot = path.join(root, 'deps');
  const complete = [];
  for (const name of await readdir(depsRoot).catch(() => [])) {
    if (name.startsWith('.') || /\.(tmp-|log)/.test(name)) continue;
    const marker = await stat(path.join(depsRoot, name, '.complete')).catch(() => null);
    if (marker) complete.push({ directory: path.join(depsRoot, name), at: marker.mtimeMs });
  }
  return shareIdenticalFiles(complete.sort((a, b) => a.at - b.at).map(item => item.directory));
}

let cleaning = null;
/**
 * What the Runner looks after on its own: copies of stopped sessions, older apps, update leftovers and folders nobody owns any more. Never touches a running session
 * (app binaries of a running session stay) and never fails the caller: what could not be cleaned is reported to `onFailure` and retried next time.
 * @param {{ root?: string, onFailure?: (error: any) => void }} [options]
 */
export function autoClean({ root = dataDir, onFailure = error => process.stderr.write(`Limpeza automática: ${error?.code ?? error?.message ?? error}\n`) } = {}) {
  cleaning ??= (async () => {
    await sweepToolchainLeftovers(path.join(root, 'toolchains')).catch(() => []);
    const holding = (await listSessions(root)).filter(holdsCleaning);
    const idle = holding.length === 0;
    if (idle) await sweepStray(root).catch(onFailure);
    await sweepOrphanMirrors(root, new Set(holding.map(session => session.repositoryId))).catch(onFailure);
    const result = await pruneCache({ root, groups: ['sessions', 'artifacts', 'oldVersions'] });
    for (const item of result.failed) onFailure(Object.assign(new Error(item.name), { code: item.code }));
    if (idle) {
      // Only garbage (interrupted installs and old failure logs): every complete dependency cache stays, since it speeds the next run.
      await pruneDependencies(root, { bytesFreed: 0, dependencyBytes: 0, dependencyCachesPruned: 0 }, { includeDependencies: false, cutoff: null, dryRun: false }).catch(onFailure);
      await shareDependencyFiles(root).catch(onFailure);
    }
  })().catch(onFailure).finally(() => { cleaning = null; });
  return cleaning;
}

/**
 * What nobody owns any more, swept only with no session running: Live Reload copies of projects no longer registered and temporary folders an interrupted run left in `tmp`.
 * Without a readable catalog no copy is judged stray, and a copy with the person's changes (or one git cannot read, like a clone still being made) always stays.
 */
async function sweepStray(root) {
  const catalogFound = await stat(path.join(root, 'catalog.json')).then(() => true, () => false);
  const owned = catalogFound ? new Set((await listWorkingCopies(root)).map(entry => entry.id)) : null;
  const candidates = [
    ...(owned ? await readdir(path.join(root, 'working-copies')).catch(() => []) : []).filter(name => !name.startsWith('.') && !owned?.has(name)).map(name => `working-copies/${name}`),
    ...(await readdir(path.join(root, 'tmp')).catch(() => [])).map(name => `tmp/${name}`)];
  for (const entry of candidates) {
    const found = await lstat(path.join(root, entry)).catch(() => null);
    if (!found || Date.now() - found.mtimeMs < STRAY_AGE_MS) continue;
    if (entry.startsWith('working-copies/') && await hasUnsavedWork(path.join(root, entry)).catch(() => true)) continue;
    await removeTree(await ownedPath(root, entry, { existing: true }));
  }
}

/**
 * The Git mirror (`git-cache/<project>`) of a project that is no longer registered, removed on its own: it is the Runner's copy, holds nothing of the person's, and the next use would clone it again.
 * A mirror stays while it is recent (the age rule of the other strays), while any session that holds cleaning belongs to the project, and whenever the catalog cannot be read.
 * Returns what went and the bytes freed.
 * @param {string} root
 * @param {Set<string>} [inUse] project ids with a session that still holds cleaning
 */
export async function sweepOrphanMirrors(root, inUse = new Set()) {
  const catalogFound = await stat(path.join(root, 'catalog.json')).then(() => true, () => false);
  if (!catalogFound) return { removed: [], bytesFreed: 0 };
  const registered = new Set(await listRegisteredIds(root));
  const removed = [];
  let bytesFreed = 0;
  for (const name of await readdir(path.join(root, 'git-cache')).catch(() => [])) {
    if (name.startsWith('.') || registered.has(name) || inUse.has(name)) continue;
    const entry = `git-cache/${name}`;
    const found = await lstat(path.join(root, entry)).catch(() => null);
    if (!found || Date.now() - found.mtimeMs < STRAY_AGE_MS) continue;
    const bytes = await sizeOf(path.join(root, entry)).catch(() => 0);
    await removeTree(await ownedPath(root, entry, { existing: true }));
    removed.push(entry); bytesFreed += bytes;
  }
  return { removed, bytesFreed };
}

/**
 * Deletes ended sessions the person chose, folder and logs. A session the Runner could not confirm stopped is read again first; one that still may
 * own a process, or is running, stays, each with its `reason` (`UNCERTAIN` or `LIVE`). Saved captures and app binaries are not session data and stay.
 */
export async function removeSessions({ root = dataDir, sessionIds, verify = verifySession }) {
  const chosen = new Set(sessionIds);
  const result = { removed: [], kept: [] };
  for (let session of await listSessions(root)) {
    if (!chosen.has(session.id)) continue;
    if (isUncertain(session)) {
      await verify(root, session.id).catch(() => {});
      session = (await listSessions(root)).find(item => item.id === session.id) ?? session;
    }
    if (!hasEnded(session)) { result.kept.push({ id: session.id, reason: isUncertain(session) ? 'UNCERTAIN' : 'LIVE' }); continue; }
    const sessionRoot = await ownedPath(root, `sessions/${session.id}`, { existing: true });
    await releaseLogStore(sessionRoot, session.id);
    await removeTree(sessionRoot);
    result.removed.push(session.id);
  }
  return result;
}

/** LRU by age: a complete cache is "used" when installed or reused (deps-cache touches its marker). */
async function unusedSince(marker, cutoff) {
  if (cutoff === null) return false;
  const marked = await stat(marker).catch(() => null);
  return Boolean(marked) && marked.mtimeMs < cutoff;
}

// Receipts and screenshots are evidence and stay; only binaries no longer wanted go.
const ARTIFACT_EVIDENCE = new Set(['receipt.json', 'screen.png']);
const readJson = async file => JSON.parse(await readFile(file, 'utf8').catch(() => 'null'));

/** Keeps the newest binary per project and platform, every binary a build reuse still points at and the one of every session still running; with a cutoff, younger binaries stay too. */
async function pruneArtifacts(root, result, cutoff = null, dryRun = false, running = new Set()) {
  const artifacts = path.join(root, 'artifacts'), cache = path.join(root, 'build-cache');
  const receipts = [];
  for (const session of await readdir(artifacts).catch(() => [])) {
    const receipt = await readJson(path.join(artifacts, session, 'receipt.json'));
    if (receipt?.file) receipts.push({ session, receipt });
  }
  const newest = new Map();
  for (const item of receipts) {
    const key = `${item.receipt.repositoryId}:${item.receipt.platform}`;
    if (!newest.has(key) || newest.get(key).receipt.builtAt < item.receipt.builtAt) newest.set(key, item);
  }
  const keep = new Set([...newest.values()]);
  // Reuse records of older binaries go first; otherwise every binary would stay pinned by its own record.
  const newestFiles = new Set([...keep].map(item => item.receipt.file)), reused = new Set();
  for (const name of await readdir(cache).catch(() => [])) {
    const file = (await readJson(path.join(cache, name)))?.receipt?.file;
    if (newestFiles.has(file)) reused.add(file);
    else if (!dryRun) await rm(await ownedPath(cache, name, { existing: true }), { force: true });
  }
  for (const item of receipts) {
    if (keep.has(item) || running.has(item.session) || reused.has(item.receipt.file) || (cutoff !== null && Date.parse(item.receipt.builtAt) >= cutoff)) continue;
    const directory = await ownedPath(root, `artifacts/${item.session}`, { existing: true });
    let freed = 0;
    for (const name of await readdir(directory)) {
      if (ARTIFACT_EVIDENCE.has(name)) continue;
      freed += await sizeOf(path.join(directory, name));
      if (!dryRun) await removeTree(await ownedPath(directory, name, { existing: true }));
    }
    if (freed) { result.bytesFreed += freed; result.artifactBytes += freed; result.artifactsPruned++; }
  }
}
