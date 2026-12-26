import { ScrollText } from 'lucide-react';
import { messageFor } from '../../../../../shared/runner/model/runner-error';
import { AgentControl } from '../../../agent/control/components/AgentControl';
import { ControlStatus } from '../../../agent/control/components/ControlStatus';
import { DeviceLostNotice } from '../../../device/notices/components/DeviceLostNotice';
import { PageStoppedNotice } from '../../../device/notices/components/PageStoppedNotice';
import { SessionNotice } from './SessionNotice';
import type { Platform } from '../../../../agents/connection/types/agent-commands.types';
import type { Session } from '../../../shared/state/types/session.types';
import { failureOf } from '../../../shared/state/model/session-text';

/** What is true of the app now that the person should know: each with its way out. */
export function AppNotices({ session, running, active, screenLive, stopping, onStop, showErrors }: { session: Session; running: boolean; active: boolean; screenLive: boolean; stopping: boolean; onStop: () => void; showErrors: () => void }) {
  const liveState = session.liveReload?.state;
  return <>
      {failureOf(session) && <SessionNotice alert tone="danger" title="A sessão não chegou ao fim" action={session.state === 'FAILED' ? <button type="button" onClick={showErrors}><ScrollText size={16} aria-hidden="true" />Ver erros</button> : undefined}>{failureOf(session)}</SessionNotice>}
      {running && session.appStatus !== 'DEVICE_LOST' && <AgentControl sessionId={session.id} active={active} platform={session.platform as Platform} />}
      {running && session.platform !== 'web' && session.appStatus !== 'DEVICE_LOST' && <ControlStatus sessionId={session.id} device={session.device || 'aparelho'} active={active} appConnected={Boolean(session.deviceRequests)} live={screenLive} />}
      {running && liveState === 'FAILED' && <SessionNotice tone="warn" title={session.sourceMode === 'ref' ? 'O app não está recebendo as telas do Runner' : 'O Live Reload não está funcionando'} testId="live-reload-failed"
        action={session.liveReload?.action === 'restart' ? <button type="button" disabled={stopping} onClick={onStop}>Parar para iniciar de novo</button> : undefined}>{messageFor(session.liveReload?.code ?? 'CORE_FAILURE')}</SessionNotice>}
      {running && liveState === 'UNAVAILABLE' && session.liveReload?.code !== 'LIVE_RELOAD_BRANCH_APP' && <SessionNotice tone="info" title="Sem Live Reload" testId="live-reload-unavailable">{messageFor(session.liveReload?.code ?? 'CORE_FAILURE')}</SessionNotice>}
      {running && session.appStatus === 'CLOSED' && <SessionNotice tone="warn" title="App fechado">{messageFor('APP_CLOSED_ON_DEVICE')}</SessionNotice>}
      {running && session.appStatus === 'PAGE_STOPPED' && <PageStoppedNotice sessionId={session.id} />}
      {running && session.appStatus === 'DEVICE_LOST' && <DeviceLostNotice sessionId={session.id} virtual={Boolean(session.emulator || session.simulator)} />}
      {session.appInspector === 'NOT_LISTED' && <SessionNotice tone="info" title="Console e rede do app">O iPhone não listou este app para leitura. Se o Inspetor Web estiver desligado, ligue em Ajustes → Apps → Safari → Avançado.</SessionNotice>}
      {session.appReady === 'FAILED' && <SessionNotice alert tone="danger" title="A tela do app deu erro ao carregar" action={<button type="button" onClick={showErrors}><ScrollText size={16} aria-hidden="true" />Ver erros</button>}>
</SessionNotice>}
  </>;
}
