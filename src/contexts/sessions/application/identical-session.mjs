import { LIVE_STATES } from '../../../shared/domain/sessions/session-states.mjs';
import { chooseTarget, listTargets } from '../../devices/infrastructure/inventory/device-targets.mjs';
import { findRepository, forSourceMode } from '../../projects/application/registration/catalog.mjs';
import { readHead, readRef } from '../../source/infrastructure/git/git-sources.mjs';
import { sameVersion, versionOf } from './project-links.mjs';
import { listSessions } from './session.mjs';

const linksKey = links => JSON.stringify((links ?? []).map(link => [link.repositoryId, link.sourceMode, link.ref ?? '']).sort());
const RUNNING_STATES = new Set([...LIVE_STATES].filter(state => !['STOPPING', 'STOP_FAILED'].includes(state)));

/** What a start means, as one key: the same key is the same session. The device stays as asked (Automático is not any device). */
export const intentKey = input => JSON.stringify([input.repositoryId, input.stage, input.platform, input.variant ?? '', input.sourceMode ?? 'local', input.ref ?? '', input.device ?? '', input.androidUser ?? '', linksKey(input.links)]);

/** The commit a selection means now, as the checkout knows it (never the network); undefined when it cannot be read. */
async function currentCommit(root, input) {
  const registered = await findRepository(root, input.repositoryId, { optional: true });
  if (!registered) return undefined;
  const { checkoutPath } = forSourceMode(registered, input.sourceMode ?? 'local');
  return (await (input.sourceMode === 'ref' ? readRef(checkoutPath, input.ref) : readHead(checkoutPath)).catch(() => null))?.sha;
}

/**
 * The session in progress that already is exactly what this selection would start: the same project, code (down to the commit), environment, variant and platform, and on a device the same device and profile.
 * A second one would only spend the same resources, and on one device it would take the other out of sight. Anything that differs (another device, branch, a branch with a new commit, environment) is free to start.
 * `also` adds sessions the disk does not list yet (accepted, still starting); `liveState` gives the state a running one holds before it is saved.
 * @returns {Promise<{ id: string, state: string } | null>}
 */
export async function findIdenticalSession(root, input, { deviceList = listTargets, commitSha, also = [], liveState = () => undefined } = {}) {
  const selection = { sourceMode: input.sourceMode ?? 'local', variant: input.variant ?? '' };
  const known = new Map((await listSessions(root)).map(session => [session.id, session]));
  for (const extra of also) known.set(extra.id, { ...known.get(extra.id), ...extra });
  let candidates = [...known.values()].filter(session => !session.install && RUNNING_STATES.has(liveState(session.id) ?? session.state) && session.repositoryId === input.repositoryId && session.stage === input.stage
    && session.platform === input.platform && (session.variant ?? '') === selection.variant && sameVersion(versionOf(session), { sourceMode: selection.sourceMode, ref: input.ref })
    && linksKey(session.intent?.links) === linksKey(input.links) && (session.intent?.androidUser ?? '') === (input.androidUser ?? ''));
  if (!candidates.length) return null;
  const sha = commitSha ?? await currentCommit(root, input);
  // A session that has no commit yet is still being accepted: it counts, and a moved branch is a new session.
  candidates = candidates.filter(session => !session.commitSha || !sha || session.commitSha === sha);
  const found = input.platform === 'web' ? candidates[0] : await sameDevice(candidates, input, deviceList);
  return found ? { id: found.id, state: liveState(found.id) ?? found.state } : null;
}

async function sameDevice(candidates, input, deviceList) {
  const device = chooseTarget(await deviceList(input.platform).catch(() => []), input.device);
  return candidates.find(session => device ? session.device?.id === device.id || session.intent?.device === device.id : session.intent?.device === input.device);
}
