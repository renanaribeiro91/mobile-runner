import { useState } from 'react';
import { isSharing } from '../../../links/share/components/ShareSession';
import type { linkReader } from '../../../links/projects/model/session-links';
import type { Session } from '../../../shared/state/types/session.types';
import type { StopRequest } from '../../../stop/dialog/types/stop-dialog.types';
import { platformName } from '../../../workspace/facts/components/SessionFacts';
import type { SessionActions } from '../../actions/hooks/use-session-actions';

/**
 * Stopping asks only when there is a real choice: another session that uses it, a recording, a LAN share, a linked project still running.
 * Otherwise it stops at once; the logs stay and "Iniciar novamente" brings it back.
 */
export function useStopRequest({ sessions, nameOf, linksOf, stop }: { sessions: Session[]; nameOf: (repositoryId?: string) => string; linksOf: ReturnType<typeof linkReader>; stop: SessionActions['stop'] }) {
  const [request, setRequest] = useState<StopRequest | null>(null);
  function ask(session: Session, { recording = false } = {}) {
    const shared = isSharing(session.id);
    if (session.usedBy?.length || recording || shared || linksOf(session).some(link => link.alive)) setRequest({ id: session.id, label: nameOf(session.repositoryId), recording, shared });
    else void stop(session.id);
  }
  const session = sessions.find(item => item.id === request?.id);
  const users = (session?.usedBy ?? []).map(user => {
    const host = sessions.find(item => item.id === user.id);
    return { id: user.id, text: [nameOf(user.repositoryId), host ? platformName(host.platform ?? '') : '', host?.device].filter(Boolean).join(' · ') };
  });
  return { request, session, users, ask, clear: () => setRequest(null) };
}
