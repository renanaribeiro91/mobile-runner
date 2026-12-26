import { useEffect, useState } from 'react';
import { useRunner } from '../../../../../shared/runner/model/runner';
import { messageFor } from '../../../../../shared/runner/model/runner-error';
import { AppNotices } from '../../notices/components/AppNotices';
import { DeviceScreen } from '../../../device/screen/components/DeviceScreen';
import type { DeviceControls } from '../../../device/screen/types/device-screen.types';
import { LiveBadge } from './LiveBadge';
import { NavigationBar } from '../../../device/navigation/components/NavigationBar';
import { ObserveTabs } from '../../tabs/components/ObserveTabs';
import { SessionActionsBar } from './SessionActionsBar';
import { SessionFacts, spoken } from '../../facts/components/SessionFacts';
import { SessionLogs } from '../../../logs/panel/components/SessionLogs';
import { SessionNotice } from '../../notices/components/SessionNotice';
import { SessionProgress } from '../../progress/components/SessionProgress';
import { SessionRelations } from '../../../links/projects/components/SessionRelations';
import type { Observe } from '../../tabs/constants/session-observe.constants';
import { appDependence, sessionDetails, sessionStatus, when } from '../../../shared/state/model/session-text';
import { ShareDetails } from '../../../links/share/components/ShareSession';
import { SpaceBar } from '../../../list/space/components/SpaceBar';
import { TicketNotice } from '../../ticket/components/TicketNotice';
import { useTicket } from '../../ticket/hooks/use-ticket';
import { terminalStates } from '../../../shared/state/model/status';
import { isRunning } from '../../../../../../../src/shared/domain/sessions/states/session-states.mjs';
import type { WorkspaceProps } from '../types/session-workspace.types';

/** The tab the person was on stays when another session opens. */
let lastObserve: Observe = 'logs';
/** The open session: the session in its header (code, Live Reload, Parar), the device beside its screen (its own Capturar and Gravar) and what to watch in tabs. */
export function SessionWorkspace({ row, choices, pick, showAll, session, label, stage, active, errorsRequest, onErrorsShown, stopping, rerunning, revealing, relations, onAskStop, onRetryStop, onRerun, onReveal, showErrors }: WorkspaceProps) {
  const [controls, setControls] = useState<DeviceControls | null>(null);
  const askStop = () => onAskStop({ recording: Boolean(controls?.recording) });
  const ticket = useTicket(session.id);
  const [screenLive, setScreenLive] = useState(false);
  const [observe, setObserve] = useState<Observe>(lastObserve);
  const [picking, setPicking] = useState(false);
  useEffect(() => { if (observe !== 'inspector') setPicking(false); }, [observe]);
  // The Elements panel's own arrow picks on the mirrored screen, as in Chrome: the pointer is over the mirror, not the page.
  useRunner('inspector.inspectMode', payload => {
    const { sessionId: id, on } = (payload ?? {}) as { sessionId?: string; on?: boolean };
    if (id === session.id) setPicking(Boolean(on));
  });
  const [copied, setCopied] = useState<'idle' | 'ok' | 'failed'>('idle');
  const copy = (address: string) => { navigator.clipboard.writeText(address).then(() => setCopied('ok'), () => setCopied('failed')); };
  useEffect(() => { if (copied === 'idle') return; const timer = setTimeout(() => setCopied('idle'), 2500); return () => clearTimeout(timer); }, [copied]);
  const identity = [spoken(row), when(row.createdAt) && `iniciada ${when(row.createdAt)}`].filter(Boolean).join(', ');
  const terminal = terminalStates.has(session.state);
  const running = isRunning(session);
  const liveState = session.liveReload?.state;
  const needs = running ? appDependence(session) : '';
  // The inspector, the environment and the measures read a live app: with the session over only the logs remain.
  useEffect(() => { if (!running) setObserve('logs'); }, [running]);
  const hasDevice = Boolean(session.screen && running);
  const physicalIphone = session.platform === 'ios' && !session.simulator;
  const status = sessionStatus(session, hasDevice);
  const liveBadge = liveState === 'ACTIVE' && !terminal ? <LiveBadge requests={session.deviceRequests} tested={session.sourceMode === 'ref'} /> : null;
  // What the saved files are called: project, then the branch it ran, then what the file is.
  const fileBase = [label, session.sourceMode === 'ref' ? session.ref : session.commit?.branch].filter(Boolean).join('-');
  return <div className="session-space" data-testid="session-space">
    <SpaceBar choices={choices} id={session.id} pick={pick} showAll={showAll} actionsLabel="Ações da sessão" identity={<SessionFacts row={row} />}
      facts={[status && <li key="state"><span data-testid="session-state">{status}</span></li>, needs && <li key="note"><span className="session-note" data-testid="session-source-note">{needs}</span></li>, liveBadge && <li key="live">{liveBadge}</li>].filter(Boolean)}
      actions={<SessionActionsBar session={session} identity={identity} running={running} stopping={stopping} rerunning={rerunning} revealing={revealing} powerOff={controls?.powerOff} gathering={ticket.busy} onTicket={() => { void ticket.gather(); }}
        onStop={askStop} onRetryStop={onRetryStop} onRerun={onRerun} onReveal={onReveal} onCopy={copy} />} />
    <SessionProgress session={session} />
    <div className="session-messages">
      {session.platform === 'web' && session.serverUrl && running && <ShareDetails sessionId={session.id} />}
      {copied !== 'idle' && <SessionNotice tone="info">{copied === 'ok' ? 'Endereço copiado.' : messageFor('CORE_FAILURE')}</SessionNotice>}
      <TicketNotice {...ticket} />
      <SessionRelations {...relations} session={session} running={running} stopping={stopping} onStop={askStop} />
      <AppNotices session={session} running={running} active={active} screenLive={screenLive} stopping={stopping} onStop={askStop} showErrors={showErrors} />
    </div>
    {running && (hasDevice || session.platform === 'web') && <NavigationBar key={`navigation-${session.id}`} sessionId={session.id} web={session.platform === 'web'} />}
    <div className={hasDevice ? 'session-work with-device' : 'session-work'}>
      {hasDevice && <div className="session-device">
        <DeviceScreen key={session.id} sessionId={session.id} fileName={fileBase} deviceName={session.device} deviceOs={session.deviceOs} onControls={setControls} onLive={setScreenLive}
          ios={session.platform === 'ios'} emulator={session.emulator} simulator={session.simulator} canStartOver={Boolean(session.artifact?.appId)} kind={session.emulator ? 'Emulador' : session.simulator ? 'Simulador' : 'Aparelho físico'}
          badge={false} picking={picking} onPickEnd={() => setPicking(false)}
          note={physicalIphone && liveState === 'ACTIVE' && !session.deviceRequests && <SessionNotice tone="info">Se o iPhone pedir “Permitir encontrar dispositivos na rede local”, toque em <strong>Permitir</strong>. Use o mesmo Wi-Fi do Mac.</SessionNotice>} />
      </div>}
      <ObserveTabs session={session} running={running} active={active} observe={observe} onObserve={tab => { lastObserve = tab; setObserve(tab); }}>
        <SessionLogs sessionId={session.id} fileName={`${fileBase}-logs`} visible={!running || observe === 'logs'} state={session.state} label={[label, stage].filter(Boolean).join(' · ')} active={active} errorsRequest={errorsRequest} onErrorsShown={onErrorsShown} about={sessionDetails(session, label, stage)} />
      </ObserveTabs>
    </div>
  </div>;
}
