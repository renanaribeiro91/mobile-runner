// @ts-check
import { holdsCleaning, isUncertain } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { runnerAvds } from '../../../devices/infrastructure/android/emulator/avd.mjs';
import { listSessions } from '../../../sessions/application/store/session-store.mjs';
import { sessionIsGone, verifySession } from '../../../sessions/application/store/session-recovery.mjs';
import { pruneBuiltApps, pruneDependencyCaches, pruneOldVersions, pruneWorkingCopies } from './prune-groups.mjs';
import { pruneEmulators, pruneFolders } from './prune-items.mjs';
import { pruneSessionOutputs, pruneSessionRecords } from './prune-sessions.mjs';
import { removeSessions } from '../sessions/remove-sessions.mjs';
import { FOLDER_GROUPS, DAY_MS } from './cache-prune.constants.mjs';

/** The sessions as they are now: one the Runner could not confirm stopped is read again, and when nothing of it runs its copy is cleaned like any ended one. */
async function sessionsNow(/** @type {string} */ root, /** @type {{ dryRun: boolean, probes: any, verify: typeof verifySession }} */ { dryRun, probes, verify }) {
  return Promise.all((await listSessions(root)).map(async session => {
    if (!isUncertain(session) || !(await sessionIsGone(root, session, probes).catch(() => false))) return session;
    if (!dryRun) await verify(root, session.id, probes).catch(() => {});
    return { ...session, state: session.state === 'STOP_FAILED' ? 'STOPPED' : session.state, reason: 'PROCESS_EXITED' };
  }));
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
  const cutoff = maxAgeDays === null ? null : Date.now() - maxAgeDays * DAY_MS;
  const selected = new Set(groups ?? ['sessions']);
  const wanted = (/** @type {string} */ id) => selected.has(id);
  const sessions = await sessionsNow(root, { dryRun, probes, verify });
  const installing = Boolean(await working());
  /** @type {import('./prune-items.mjs').PruneResult} */
  const result = { installing, sessionsPruned: 0, dependencyCachesPruned: 0, artifactsPruned: 0, bytesFreed: 0, skippedLive: 0, skippedUncertain: 0, groups: {}, kept: [], failed: [],
    blockedBy: sessions.filter(holdsCleaning).map(session => ({ id: session.id, repositoryId: session.repositoryId, state: session.state, platform: session.platform, uncertain: isUncertain(session) })) };
  const cleaning = { root, dryRun, busy: result.blockedBy.length > 0 || installing, sessions, result };
  const emulators = wanted('androidSdk') || wanted('androidEmulator') ? await avds().catch(() => []) : [];
  const outputs = wanted('sessions') ? pruneSessionOutputs(cleaning) : Promise.resolve(new Map());
  /** @type {Promise<unknown>[]} */
  const tasks = [outputs];
  if (wanted('sessionRecords')) tasks.push(outputs.then(held => pruneSessionRecords(cleaning, held, removeRecords)));
  if (wanted('dependencies') || cutoff !== null || groups === undefined) tasks.push(pruneDependencyCaches(cleaning, { whole: wanted('dependencies'), cutoff }));
  if (wanted('artifacts') || cutoff !== null) tasks.push(pruneBuiltApps(cleaning, { whole: wanted('artifacts'), cutoff }));
  for (const [id, folders] of Object.entries(FOLDER_GROUPS)) if (wanted(id)) tasks.push(pruneFolders(cleaning, id, folders, { held: id === 'androidSdk' && emulators.some(avd => avd.running) }));
  if (wanted('androidEmulator')) tasks.push(pruneEmulators(cleaning, emulators));
  if (wanted('oldVersions')) tasks.push(pruneOldVersions(cleaning));
  if (wanted('workingCopies')) tasks.push(pruneWorkingCopies(cleaning));
  await Promise.all(tasks);
  return result;
}
