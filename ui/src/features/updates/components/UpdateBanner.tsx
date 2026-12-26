import { useEffect, type ReactElement } from 'react';
import { AlertTriangle, CheckCircle2, Download, Loader2, RotateCcw, X } from 'lucide-react';
import { messageFor } from '../../../shared/runner/model/runner-error';
import type { UpdateStatus, UpdateStep } from '../types/update.types';
import { useSessionRunning } from '../hooks/use-session-running';
import '../styles/updates.css';
import { SHOWN_CHANGES } from '../constants/update-banner.constants.ts';
import type { Props } from '../types/update-banner.types';

const stepLabel: Record<UpdateStep, string> = {
  download: 'Baixando a nova versão…',
  dependencies: 'Preparando os arquivos necessários…',
  build: 'Preparando o aplicativo…',
  ready: 'Finalizando…',
};
const done = <CheckCircle2 size={18} aria-hidden />;
const working = <Loader2 size={18} className="update-spin" aria-hidden />;
const icons: Record<Exclude<UpdateStatus['phase'], 'idle'>, ReactElement> = {
  available: <Download size={18} aria-hidden />, preparing: working, applying: working, ready: done, applied: done, error: <AlertTriangle size={18} aria-hidden />,
};

function textOf({ phase, current, latest, step, error }: UpdateStatus, sessionRunning: boolean | null) {
  if (phase === 'available') return `Nova versão ${latest} disponível.`;
  if (phase === 'preparing') return `Preparando a versão ${latest}… ${step ? stepLabel[step] : ''}`.trim();
  if (phase === 'ready') return `A versão ${latest} está pronta.${sessionRunning ? ' Pare as sessões em andamento para atualizar.' : ''}`;
  if (phase === 'applying') return 'Atualizando… o Runner vai reiniciar.';
  if (phase === 'applied') return `Atualizado para a versão ${current}.`;
  return error ?? messageFor('CORE_FAILURE');
}

/** Only the items of the notes: the version line and the section headings are layout, not changes. */
function Changes({ notes = '' }: { notes?: string }) {
  const items = notes.split('\n').flatMap(line => /^\s*[-*+]\s+(.+)$/.exec(line)?.[1].trim() || []);
  const more = items.length - SHOWN_CHANGES;
  if (!items.length) return null;
  return <details><summary>O que mudou</summary><ul>{items.slice(0, SHOWN_CHANGES).map(line => <li key={line}>{line}</li>)}</ul>{more > 0 && <p className="hint">E mais {more} {more === 1 ? 'mudança' : 'mudanças'}.</p>}</details>;
}

export function UpdateBanner({ status, onPrepare, onApply, onDismiss }: Props) {
  const { phase, latest, notes } = status;
  const sessionRunning = useSessionRunning(phase === 'ready');
  // biome-ignore lint/correctness/useExhaustiveDependencies: applies once, when the ready version meets a machine with no session running.
  useEffect(() => { if (phase === 'ready' && status.wantsApply && sessionRunning === false) onApply(); }, [phase, status.wantsApply, sessionRunning]);
  if (phase === 'idle') return null;
  const busy = phase === 'preparing' || phase === 'applying', failed = phase === 'error';
  return <section className={`notice update-banner update-${phase}`} data-tone={failed ? undefined : 'ok'} role={failed ? 'alert' : 'status'} aria-live="polite" aria-busy={busy}>
    <span className="update-icon">{icons[phase]}</span>
    <div className="update-body">
      <p>{textOf(status, sessionRunning)}</p>
      {phase === 'available' && <Changes notes={notes} />}
    </div>
    <div className="update-actions">
      {phase === 'available' && <button type="button" className="primary" onClick={onPrepare}><Download size={16} aria-hidden="true" />Atualizar</button>}
      {phase === 'ready' && <button type="button" className="primary" onClick={onApply} disabled={sessionRunning !== false}>Atualizar</button>}
      {failed && latest && <button type="button" onClick={onPrepare}><RotateCcw size={16} aria-hidden="true" />Tentar de novo</button>}
      {!busy && <button type="button" className="ghost update-close" onClick={onDismiss} aria-label="Fechar aviso"><X size={14} aria-hidden /></button>}
    </div>
  </section>;
}
