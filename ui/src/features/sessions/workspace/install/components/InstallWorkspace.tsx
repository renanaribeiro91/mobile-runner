import { useMemo, useState } from 'react';
import { Play, RotateCcw, Trash2, X } from 'lucide-react';
import { iconSize } from '../../../../../shared/icons/components/icons';
import { messageFor, explain } from '../../../../../shared/runner/model/runner-error';
import { CANCELLABLE_STATES, cancelInstall, installNote, removeInstalls, startInstall, type InstallOperation } from '../../../../installs/model/installs';
import { ConfirmDialog } from '../../../../../shared/choice/components/confirm';
import { SessionLogs } from '../../../logs/panel/components/SessionLogs';
import { SessionNotice } from '../../notices/components/SessionNotice';
import { SessionFacts, platformName, spoken } from '../../facts/components/SessionFacts';
import type { RowView } from '../../facts/types/session-facts.types';
import { SpaceBar } from '../../../list/space/components/SpaceBar';
import { formatDuration } from '../../../shared/time/model/elapsed';
import type { LogEvent } from '../../../logs/reading/types/log-model.types';

const when = (at: string) => new Date(at).toLocaleString('pt-BR', { dateStyle: 'long', timeStyle: 'short' });

/** What is known of an install, for the saved logs: the same fields the screen shows, plus where it came from, when it began and how long it took. */
function aboutOf(operation: InstallOperation, row: RowView): [string, string][] {
  const { source } = operation;
  const end = ['DONE', 'FAILED', 'CANCELLED', 'UNKNOWN'].includes(operation.state) ? new Date(operation.updatedAt).getTime() - new Date(operation.createdAt).getTime() : NaN;
  return ([['Projeto', row.label], ['Versão', row.version], ['Plataforma', platformName(row.platform)], ['Aparelho', row.device],
    ['Origem', source.kind === 'branch' ? `Branch ${source.ref ?? ''}`.trim() : `Arquivo ${source.name ?? ''}`.trim()], ['Commit', source.commit ?? ''],
    ['Início', when(operation.createdAt)], ['Duração', Number.isNaN(end) ? '' : formatDuration(end)], ['Identificador da instalação', operation.id]] as [string, string][]).filter(([, value]) => value);
}

/** The open install: the same header as a session (name and fields, state, the actions that fit) and its steps as logs, live while it runs. The app on the device does not depend on the Runner, so there is nothing else to watch. */
export function InstallWorkspace({ operation, row, choices, pick, showAll, active }: { operation: InstallOperation; row: RowView; choices: { id: string; text: string }[]; pick: (id: string) => void; showAll: () => void; active: boolean }) {
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState('');
  const [confirming, setConfirming] = useState(false);
  const entries = useMemo<LogEvent[]>(() => operation.log.map((entry, index) => ({ id: String(index), sessionId: operation.id, ts: entry.at, channel: 'runner', severity: entry.severity, message: entry.message })), [operation.log, operation.id]);
  const note = installNote(operation);
  const finished = row.ended;
  const failed = operation.state === 'FAILED';
  const running = CANCELLABLE_STATES.has(operation.state);
  async function run(action: () => Promise<unknown>) {
    setBusy(true); setFailure('');
    try { await action(); } catch (error) { setFailure(explain(error)); } finally { setBusy(false); }
  }
  const identity = spoken(row);
  const actions = <>
    {running && <button type="button" disabled={busy} aria-label={`Cancelar a instalação de ${identity}`} onClick={() => { void run(() => cancelInstall(operation.id)); }}><X size={iconSize.md} aria-hidden="true" />Cancelar</button>}
    {['FAILED', 'CANCELLED', 'UNKNOWN'].includes(operation.state) && <button type="button" className={failed ? 'primary' : undefined} disabled={busy} aria-label={`Tentar de novo a instalação de ${identity}`} onClick={() => { void run(async () => pick((await startInstall(operation.request)).id)); }}>
      {failed ? <RotateCcw size={iconSize.md} aria-hidden="true" /> : <Play size={iconSize.md} aria-hidden="true" />}Tentar de novo</button>}
    {finished && <button type="button" className="danger" disabled={busy} aria-label={`Excluir a instalação de ${identity}`} onClick={() => setConfirming(true)}><Trash2 size={iconSize.md} aria-hidden="true" />Excluir</button>}
  </>;
  return <div className="session-space" data-testid="session-space">
    <SpaceBar choices={choices} id={operation.id} pick={pick} showAll={showAll} actionsLabel="Ações da instalação" actions={actions}
      identity={<SessionFacts row={row} />}
      facts={[<li key="state"><span className="badge" data-tone={row.status[1]} data-testid="session-state">{row.status[0]}</span></li>]} />
    <div className="session-messages">
      {failed && <SessionNotice alert tone="danger" title="A instalação não chegou ao fim">{messageFor(note ?? 'INSTALL_FAILED')}{operation.errorDetail ? ` Causa: ${operation.errorDetail}` : ''}</SessionNotice>}
      {!failed && note && <SessionNotice tone="warn" title={operation.state === 'DONE' ? 'Instalado, mas' : 'Atenção'}>{messageFor(note)}</SessionNotice>}
      {operation.state === 'DONE' && operation.cleanupFailed && <SessionNotice tone="warn">{messageFor('INSTALL_CLEANUP_FAILED')}</SessionNotice>}
      {failure && <SessionNotice alert tone="danger">{failure}</SessionNotice>}
    </div>
    <div className="session-work"><SessionLogs sessionId={operation.id} fileName={`${row.label}-instalacao-logs`} label={identity} active={active} entries={entries} about={aboutOf(operation, row)} /></div>
    <ConfirmDialog open={confirming} title="Excluir esta instalação?" confirmLabel="Excluir" onCancel={() => setConfirming(false)}
      onConfirm={() => { setConfirming(false); void run(() => removeInstalls([operation.id])); }}>
      <p>O histórico desta instalação é apagado. O app instalado no aparelho continua.</p>
    </ConfirmDialog>
  </div>;
}
