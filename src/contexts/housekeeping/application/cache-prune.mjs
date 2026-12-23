// @ts-check
import path from 'node:path';
import { TERMINAL_STATES, hasEnded, holdsCleaning, isUncertain } from '../../../shared/domain/session-states.mjs';
import { sizeOf } from '../../../shared/files/disk-size.mjs';
import { ownedPath } from '../../../shared/files/owned-paths.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { removeTree } from '../../../shared/files/raw-fs.mjs';
import { runnerAvds } from '../../devices/infrastructure/android/avd.mjs';
import { listWorkingCopies, removeWorkingCopy } from '../../projects/application/working-copies.mjs';
import { listSessions, sessionIsGone, verifySession } from '../../sessions/application/session.mjs';
import { hasUnsavedWork } from '../../source/infrastructure/git-sources.mjs';
import { JDK_MAJORS } from '../../toolchain/infrastructure/toolchains.mjs';
import { sweepPrevious } from '../../updates/application/updates.mjs';
import { pruneArtifacts } from './prune-artifacts.mjs';
import { pruneDependencies } from './prune-dependencies.mjs';
import { removeSessions } from './remove-sessions.mjs';

// Rebuildable per-session outputs; state, receipts, events, artifacts and reports are evidence and stay.
const SESSION_OUTPUTS = ['workspace', 'workspaces', 'tool-home', 'tmp'];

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
