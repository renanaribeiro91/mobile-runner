import { useEffect, useState } from 'react';
import * as Tabs from '@radix-ui/react-tabs';
import { useRunner } from '../../runner';
import { messageFor } from '../../runner-error';
import { iconSize } from '../icons';
import { AppNotices } from './AppNotices';
import { DeviceScreen, type DeviceControls } from './DeviceScreen';
import { EnvironmentPanel } from './EnvironmentPanel';
import { Inspector } from './Inspector';
import { NavigationBar } from './NavigationBar';
import { PerformancePanel } from './PerformancePanel';
import { SessionActionsBar } from './SessionActionsBar';
import { SessionFacts, spoken, type RowView } from './SessionFacts';
import { SessionLogs } from './SessionLogs';
import { SessionNotice } from './SessionNotice';
import { SessionProgress } from './SessionProgress';
import { SessionRelations, type Relations } from './SessionRelations';
import type { Session } from './session.types';
import { observeTabs, type Observe } from './session-observe.constants';
import { readiness, sessionDetails, when } from './session-text';
import { ShareDetails } from './ShareSession';
import { SpaceBar } from './SpaceBar';
import { terminalStates } from './status';
import { isRunning } from '../../../../src/shared/domain/session-states.mjs';

type WorkspaceProps = { row: RowView; choices: { id: string; text: string }[]; pick: (id: string) => void; showAll: () => void; session: Session; label: string; stage: string; active: boolean; errorsRequest: boolean; onErrorsShown: () => void;
  stopping: boolean; rerunning: boolean; revealing: boolean; relations: Relations; onAskStop: (extra: { recording: boolean }) => void; onRetryStop: () => void; onRerun: () => void; onReveal: () => void; showErrors: () => void };

/** The Live Reload seal: waiting until the device asks this Mac for its first screen, then connected for good. A device that is quiet is just an app in use, not one that stopped. */
function LiveBadge({ requests, tested }: { requests?: number; tested?: boolean }) {
  const state = requests === undefined ? '' : requests ? 'connected' : 'waiting';
  const text = `${tested ? 'Branch no Runner' : 'Live Reload'}${{ '': '', waiting: ' · aguardando', connected: ' · conectado' }[state]}`;
  const title = { '': undefined, waiting: 'Aguardando o aparelho pedir a primeira tela', connected: 'O aparelho carregou o app a partir deste computador' }[state];
  return <span className="badge" title={title} data-tone={state === 'waiting' ? 'warn' : state === 'connected' ? 'ok' : undefined} data-testid="session-live">{text}</span>;
}
/** The tab the person was on stays when another session opens. */
let lastObserve: Observe = 'logs';
/** The open session: the session in its header (code, Live Reload, Parar), the device beside its screen (its own Capturar and Gravar) and what to watch in tabs. */
export function SessionWorkspace({ row, choices, pick, showAll, session, label, stage, active, errorsRequest, onErrorsShown, stopping, rerunning, revealing, relations, onAskStop, onRetryStop, onRerun, onReveal, showErrors }: WorkspaceProps) {
  const [controls, setControls] = useState<DeviceControls | null>(null);
  const askStop = () => onAskStop({ recording: Boolean(controls?.recording) });
  const [screenLive, setScreenLive] = useState(false);
  const [observe, setObserve] = useState<Observe>(lastObserve);
  const [inspectorOpened, setInspectorOpened] = useState('');
  const [picking, setPicking] = useState(false);
  useEffect(() => { if (observe !== 'inspector') setPicking(false); }, [observe]);
  useEffect(() => { if (observe === 'inspector') setInspectorOpened(session.id); }, [observe, session.id]);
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
  // What the installed app depends on: Live Reload loads from this computer, a Branch app is self-contained on the device.
  const liveState = session.liveReload?.state;
  const sourceNote = running && session.platform !== 'web' && liveState === 'ACTIVE' ? 'Este app precisa do Runner aberto; para usar sem ele, escolha Instalar o app.'
    : running && session.platform !== 'web' && session.liveReload?.code === 'LIVE_RELOAD_BRANCH_APP' ? `Instalado em ${session.device ?? 'o aparelho'}; funciona sem o Runner.` : '';
  // The inspector, the environment and the measures read a live app: with the session over only the logs remain.
  useEffect(() => { if (!running) setObserve('logs'); }, [running]);
  const hasDevice = Boolean(session.screen && running);
  const physicalIphone = session.platform === 'ios' && !session.simulator;
  const note = hasDevice && session.platform !== 'web' && session.readiness === 'APP_LAUNCHED' ? '' : readiness(session);
  const status = [note, session.state === 'APP_READY' && session.appWarnings ? `${session.appWarnings} ${session.appWarnings === 1 ? 'aviso' : 'avisos'} do app` : ''].filter(Boolean).join(' · ');
  const liveBadge = liveState === 'ACTIVE' && !terminal ? <LiveBadge requests={session.deviceRequests} tested={session.sourceMode === 'ref'} /> : null;
  // What the saved files are called: project, then the branch it ran, then what the file is.
  const fileBase = [label, session.sourceMode === 'ref' ? session.ref : session.commit?.branch].filter(Boolean).join('-');
  const logs = <SessionLogs sessionId={session.id} fileName={`${fileBase}-logs`} visible={!running || observe === 'logs'} state={session.state} label={[label, stage].filter(Boolean).join(' · ')} active={active} errorsRequest={errorsRequest} onErrorsShown={onErrorsShown} about={sessionDetails(session, label, stage)} />;
  return <div className="session-space" data-testid="session-space">
    <SpaceBar choices={choices} id={session.id} pick={pick} showAll={showAll} actionsLabel="Ações da sessão" identity={<SessionFacts row={row} />}
      facts={[status && <li key="state"><span data-testid="session-state">{status}</span></li>, sourceNote && <li key="note"><span className="session-note" data-testid="session-source-note">{sourceNote}</span></li>, liveBadge && <li key="live">{liveBadge}</li>].filter(Boolean)}
      actions={<SessionActionsBar session={session} identity={identity} running={running} stopping={stopping} rerunning={rerunning} revealing={revealing} powerOff={controls?.powerOff}
        onStop={askStop} onRetryStop={onRetryStop} onRerun={onRerun} onReveal={onReveal} onCopy={copy} />} />
    <SessionProgress session={session} />
    <div className="session-messages">
      {session.platform === 'web' && session.serverUrl && running && <ShareDetails sessionId={session.id} />}
      {copied !== 'idle' && <SessionNotice tone="info">{copied === 'ok' ? 'Endereço copiado.' : messageFor('CORE_FAILURE')}</SessionNotice>}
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
      {/* The logs keep one place whether the session runs or has ended: they never reload, and the filters and the search stay, when it stops. */}
      <Tabs.Root className="session-observe" data-single={!running || undefined} value={observe} onValueChange={value => { lastObserve = value as Observe; setObserve(value as Observe); }}>
        {running && <Tabs.List className="tabs session-tabs" aria-label="O que observar na sessão">{observeTabs.map(([id, text, Icon]) =>
          <Tabs.Trigger key={id} value={id}><Icon size={iconSize.md} aria-hidden="true" />{text}</Tabs.Trigger>)}</Tabs.List>}
        <Tabs.Content value="logs" forceMount hidden={running && observe !== 'logs'}>{logs}</Tabs.Content>
        {running && <>
          {/* Once opened it stays: coming back does not reload the DevTools frontend or lose the selected element. */}
          <Tabs.Content value="inspector" forceMount hidden={observe !== 'inspector'}>{inspectorOpened === session.id && <Inspector key={`inspector-${session.id}`} sessionId={session.id} platform={session.platform} live={running} active={observe === 'inspector' && active} />}</Tabs.Content>
          <Tabs.Content value="environment">{observe === 'environment' && <EnvironmentPanel key={`environment-${session.id}`} sessionId={session.id} platform={session.platform as 'web' | 'android' | 'ios'} screenOf={session.platform === 'web' ? session.repositoryId : undefined} />}</Tabs.Content>
          <Tabs.Content value="performance">{observe === 'performance' && <PerformancePanel key={`performance-${session.id}`} sessionId={session.id} live={running && active} />}</Tabs.Content>
        </>}
      </Tabs.Root>
    </div>
  </div>;
}
