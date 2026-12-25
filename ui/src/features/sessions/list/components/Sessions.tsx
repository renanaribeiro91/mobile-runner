import { useCallback, useMemo, useState } from 'react';
import { RefreshCw } from 'lucide-react';
import { iconSize } from '../../../../shared/components/icons';
import { Skeleton } from '../../../../shared/components/skeleton';
import { InstallWorkspace } from '../../workspace/components/InstallWorkspace';
import { NoSessions } from './NoSessions';
import { platformName } from '../../workspace/components/SessionFacts';
import { SessionHistory } from './SessionHistory';
import { SessionListNotes } from './SessionListNotes';
import { SessionHead, SessionRow } from './SessionRow';
import { SessionWorkspace } from '../../workspace/components/SessionWorkspace';
import type { Session } from '../../shared/model/session.types';
import { linkReader } from '../../links/model/session-links';
import { choiceOf, rowsOf, stageOf } from '../model/session-rows';
import { isSharing } from '../../links/components/ShareSession';
import { StopDialog } from '../../stop/components/StopDialog';
import type { StopRequest } from '../../stop/model/stop-dialog.types';
import { SwitchLinkDialog } from '../../stop/components/SwitchLinkDialog';
import type { LinkSwitch } from '../../stop/model/switch-link-dialog.types';
import { PollHealthSlot } from '../../shared/hooks/use-poll-health';
import { pollStalledText } from '../../shared/model/use-poll-health.constants.ts';
import { useSessionActions } from '../hooks/use-session-actions';
import { useSessionList } from '../hooks/use-session-list';
import '../../styles/sessions.css';

export { prefetchSessions } from '../hooks/use-session-list';

export function Sessions({ onNewSession, onConfigureRepositories, active = false, open }: { onNewSession?: () => void; onConfigureRepositories?: () => void; active?: boolean; open?: { id: string; request: number } } = {}) {
  const list = useSessionList({ active, open });
  const { sessions, installs, projects, loading, selectedId, pick, showAll, setShowAll, watching } = list;
  const { nameOf } = projects;
  const actions = useSessionActions({ ...list, active });
  const [stalledPolls, setStalledPolls] = useState<ReadonlySet<string>>(new Set());
  const reportPoll = useCallback((key: string, value: boolean) => setStalledPolls(current => current.has(key) === value ? current : value ? new Set(current).add(key) : new Set([...current].filter(item => item !== key))), []);
  const stalled = list.stalled || stalledPolls.size > 0;
  const [errorsRequest, setErrorsRequest] = useState('');
  const [stopRequest, setStopRequest] = useState<StopRequest | null>(null);
  const [linkSwitch, setLinkSwitch] = useState<LinkSwitch | null>(null);
  const linksOf = useMemo(() => linkReader(sessions, nameOf), [sessions, nameOf]);

  // Stopping asks only when there is a real choice: another session that uses it, a recording, a LAN share, a linked project still running. Otherwise it stops at once; the logs stay and "Iniciar novamente" brings it back.
  function askStop(session: Session, { recording = false } = {}) {
    const shared = isSharing(session.id);
    if (session.usedBy?.length || recording || shared || linksOf(session).some(link => link.alive)) setStopRequest({ id: session.id, label: nameOf(session.repositoryId), recording, shared });
    else void actions.stop(session.id);
  }
  const stopping = sessions.find(session => session.id === stopRequest?.id);
  const stoppingUsers = (stopping?.usedBy ?? []).map(user => {
    const host = sessions.find(session => session.id === user.id);
    return { id: user.id, text: [nameOf(user.repositoryId), host ? platformName(host.platform ?? '') : '', host?.device].filter(Boolean).join(' · ') };
  });
  const showErrors = (session: Session) => {
    const id = session.reason === 'LINKED_PROVIDER_FAILED' ? session.links?.find(link => link.state === 'FAILED')?.sessionId ?? session.id : session.id;
    pick(id); setErrorsRequest(id);
  };

  const rows = rowsOf(sessions, installs.operations, projects);
  const running = rows.filter(row => !row.ended), ended = rows.filter(row => row.ended);
  const row = rows.find(item => item.id === selectedId);
  const session = sessions.find(item => item.id === selectedId);
  const operation = installs.operations.find(item => item.id === selectedId);
  // One select replaces the list while an item is open; "Todas as sessões" brings the whole list back.
  const listing = showAll || !row;
  const space = { choices: [...running, ...(row?.ended ? [row] : [])].map(choiceOf), pick, showAll: () => setShowAll(true), active: watching };

  function sessionSpace(session: Session) {
    const { id } = session, links = linksOf(session);
    const relations = { links, openSession: pick, usedBy: (session.usedBy ?? []).map(user => ({ id: user.id, label: nameOf(user.repositoryId) })),
      switchLink: (repositoryId: string, source: LinkSwitch['source']) => { const link = links.find(item => item.repositoryId === repositoryId); if (link) setLinkSwitch({ sessionId: id, repositoryId, label: link.label, source }); },
      relink: (repositoryId: string) => { void actions.relink(id, repositoryId); }, isRelinking: (repositoryId: string) => actions.isRelinking(id, repositoryId) };
    return row && <SessionWorkspace key={id} {...space} row={row} session={session} label={nameOf(session.repositoryId)} stage={stageOf(session, projects)} errorsRequest={errorsRequest === id} onErrorsShown={() => setErrorsRequest('')}
      stopping={actions.isStopping(id) || session.state === 'STOPPING'} rerunning={actions.isRerunning(id)} revealing={actions.isRevealing(id)} relations={relations}
      onAskStop={extra => askStop(session, extra)} onRetryStop={() => { void actions.stop(id); }} onRerun={() => { void actions.rerun(id); }} onReveal={() => { void actions.revealArtifact(id); }} showErrors={() => showErrors(session)} />;
  }

  return <PollHealthSlot value={reportPoll}><section aria-labelledby="sessions-title" className="sessions">
    <span id="sessions-title" className="sr-only">Sessões</span>
    {stalled && <div className="section-head"><div /><button type="button" onClick={list.retry}><RefreshCw size={iconSize.md} aria-hidden="true" />Tentar de novo</button></div>}
    {loading && <Skeleton label="Carregando sessões…" />}
    {stalled && <p role="status" className="notice" data-tone="warn">{pollStalledText}</p>}
    <SessionListNotes notes={actions.notes} verifying={actions.verifying} onVerify={ids => { void actions.verify(ids); }} />
    {!loading && rows.length === 0 && !stalled && <NoSessions catalogState={projects.state} onNewSession={onNewSession} onConfigureRepositories={onConfigureRepositories} />}
    {installs.error && <p className="notice" data-tone="warn" role="status">O Runner não conseguiu ler as instalações. Elas voltam quando o Runner responder.</p>}
    {listing && running.length > 0 && <><SessionHead /><section className="session-list" aria-label="Sessões em andamento">{running.map(item => <SessionRow key={item.id} row={item} live selectedId={selectedId} setSelectedId={pick} />)}</section></>}
    {!listing && (session ? sessionSpace(session) : operation && <InstallWorkspace key={operation.id} operation={operation} row={row} {...space} />)}
    <SessionHistory visible={listing} rows={ended} selectedId={selectedId} pick={pick} isInstall={list.isInstall} removing={actions.removing} onRemove={actions.remove} />
    <SwitchLinkDialog change={linkSwitch} onCancel={() => setLinkSwitch(null)} onConfirm={({ sessionId, repositoryId, source }) => { setLinkSwitch(null); void actions.relink(sessionId, repositoryId, source); }} />
    <StopDialog request={stopRequest} session={stopping} links={stopping ? linksOf(stopping) : []} users={stoppingUsers} onCancel={() => setStopRequest(null)}
      onConfirm={choice => { setStopRequest(null); if (stopping) void actions.stopChosen(stopping.id, choice); }} />
  </section></PollHealthSlot>;
}
