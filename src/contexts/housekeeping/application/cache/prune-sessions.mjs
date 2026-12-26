// @ts-check
import path from 'node:path';
import { hasEnded, isUncertain } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { TERMINAL_STATES } from '../../../../shared/domain/sessions/states/session-states.constants.mjs';
import { sizeOf } from '../../../../shared/files/disk/disk-size.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { removeTree } from '../../../../shared/files/content/raw-fs.mjs';
import { SESSION_OUTPUTS } from './prune-groups.constants.mjs';
import { sum } from './prune-items.mjs';

/** @typedef {import('./prune-items.mjs').Cleaning} Cleaning */

/** The copies of code of the sessions that ended; how much each session had, by id. @param {Cleaning} cleaning */
export async function pruneSessionOutputs({ root, dryRun, sessions, result }) {
  const outputs = { bytes: 0, freed: 0 };
  /** @type {Map<string, number>} */
  const bySession = new Map();
  for (const session of sessions) {
    if (isUncertain(session)) { result.skippedUncertain++; continue; }
    if (!TERMINAL_STATES.has(session.state)) { result.skippedLive++; continue; }
    const sessionRoot = await ownedPath(root, `sessions/${session.id}`, { existing: true });
    let freed = 0;
    for (const name of SESSION_OUTPUTS) {
      const bytes = await sizeOf(path.join(sessionRoot, name));
      if (!bytes) continue;
      if (!dryRun) await removeTree(await ownedPath(sessionRoot, name, { existing: true }));
      freed += bytes; result.bytesFreed += bytes;
    }
    if (!freed) continue;
    outputs.bytes += freed; outputs.freed += freed;
    bySession.set(session.id, freed);
    result.sessionsPruned++;
  }
  result.groups.sessions = outputs;
  return bySession;
}

/** The sessions themselves. `outputs` is what the copies of the same sessions held: a measure must not count them twice. @param {Cleaning} cleaning @param {Map<string, number>} outputs @param {(ids: string[]) => Promise<{ removed: string[] }>} removeRecords */
export async function pruneSessionRecords({ root, dryRun, sessions, result }, outputs, removeRecords) {
  const folder = path.join(root, 'sessions');
  const counted = (/** @type {number} */ bytes, /** @type {number | undefined} */ already = 0) => Math.max(0, bytes - (dryRun ? already : 0));
  const candidates = sessions.filter(session => TERMINAL_STATES.has(session.state) || isUncertain(session));
  const sizes = await Promise.all(candidates.map(async session => counted(await sizeOf(path.join(folder, session.id)), outputs.get(session.id))));
  const freedOf = (/** @type {(session: any) => boolean} */ gone) => sum(candidates.map((session, index) => gone(session) ? sizes[index] : 0));
  const group = result.groups.sessionRecords = { bytes: counted(await sizeOf(folder), sum([...outputs.values()])), freed: freedOf(hasEnded) };
  if (dryRun) return;
  const { removed } = await removeRecords(candidates.map(session => session.id));
  group.freed = freedOf(session => removed.includes(session.id));
  result.bytesFreed += group.freed;
}
