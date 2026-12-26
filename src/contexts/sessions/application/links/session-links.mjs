// @ts-check
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { LIVE_STATES } from '../../../../shared/domain/sessions/states/session-states.constants.mjs';
import { listSessions } from '../store/session-store.mjs';

// A link switched to the published address no longer uses the provider's session.
const uses = (consumer, providerId) => consumer.links?.some(link => link.sessionId === providerId && link.source !== 'published');

/**
 * Who uses whom, derived from the live consumers (the only ones that record links): a provider gets `usedBy`,
 * and each link of a consumer carries the state of the session serving it.
 */
export function withLinkUsers(sessions) {
  const byId = new Map(sessions.map(session => [session.id, session]));
  return sessions.map(session => {
    const usedBy = sessions.filter(other => LIVE_STATES.has(other.state) && uses(other, session.id)).map(other => ({ id: other.id, repositoryId: other.repositoryId }));
    const orphan = !usedBy.length && LIVE_STATES.has(session.state) && sessions.some(other => other.links?.some(link => link.sessionId === session.id));
    return { ...session, ...(session.links?.length ? { links: session.links.map(link => ({ ...link, state: byId.get(link.sessionId)?.state ?? 'STOPPED' })) } : {}), ...(usedBy.length ? { usedBy } : {}), ...(orphan ? { unused: true } : {}) };
  });
}
/** The provider sessions a stop may take along: linked by this session and used by no other live one. */
export async function checkedAlsoStop(runnerRoot, consumerId, ids) {
  if (!ids.length) return [];
  const sessions = await listSessions(runnerRoot);
  const consumer = sessions.find(session => session.id === consumerId);
  for (const id of ids) {
    requireCondition(consumer?.links?.some(link => link.sessionId === id), 'ARGUMENT_INVALID');
    requireCondition(!sessions.some(other => other.id !== consumerId && LIVE_STATES.has(other.state) && uses(other, id)), 'LINKED_PROVIDER_IN_USE');
  }
  return ids;
}

