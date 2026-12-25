import type { LinkView } from '../components/LinkedProjects';
import { platformName } from '../../workspace/components/SessionFacts';
import type { Session } from '../../shared/model/session.types';
import { terminalStates } from '../../shared/model/status';

/** A linked project with who else still uses its session: one nobody else uses can stop along. */
export type LinkedView = LinkView & { startedHere: boolean; others: string[] };

export function linkReader(sessions: Session[], nameOf: (repositoryId?: string) => string) {
  const users = new Map<string, Session[]>();
  for (const session of sessions) if (!terminalStates.has(session.state)) for (const link of session.links ?? []) users.set(link.sessionId, [...(users.get(link.sessionId) ?? []), session]);
  return (session: Session): LinkedView[] => (session.links ?? []).map(link => ({ ...link, label: nameOf(link.repositoryId), alive: !terminalStates.has(link.state),
    others: (users.get(link.sessionId) ?? []).filter(other => other.id !== session.id).map(other => `${nameOf(other.repositoryId)} (${platformName(other.platform ?? '')})`) }));
}
