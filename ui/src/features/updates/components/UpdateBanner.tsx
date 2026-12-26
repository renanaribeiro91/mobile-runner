import { useEffect } from 'react';
import { Download, RotateCcw, X } from 'lucide-react';
import { useSessionRunning } from '../hooks/use-session-running';
import '../styles/updates.css';
import type { Props } from '../types/update-banner.types';
import { UpdateIcon } from './UpdateIcon';
import { textOf } from '../model/update-text';
import { UpdateChanges } from './UpdateChanges';

export function UpdateBanner({ status, onPrepare, onApply, onDismiss }: Props) {
  const { phase, latest, notes } = status;
  const sessionRunning = useSessionRunning(phase === 'ready');
  // biome-ignore lint/correctness/useExhaustiveDependencies: applies once, when the ready version meets a machine with no session running.
  useEffect(() => { if (phase === 'ready' && status.wantsApply && sessionRunning === false) onApply(); }, [phase, status.wantsApply, sessionRunning]);
  if (phase === 'idle') return null;
  const busy = phase === 'preparing' || phase === 'applying', failed = phase === 'error';
  return <section className={`notice update-banner update-${phase}`} data-tone={failed ? undefined : 'ok'} role={failed ? 'alert' : 'status'} aria-live="polite" aria-busy={busy}>
    <span className="update-icon"><UpdateIcon phase={phase} /></span>
    <div className="update-body">
      <p>{textOf(status, sessionRunning)}</p>
      {phase === 'available' && <UpdateChanges notes={notes} />}
    </div>
    <div className="update-actions">
      {phase === 'available' && <button type="button" className="primary" onClick={onPrepare}><Download size={16} aria-hidden="true" />Atualizar</button>}
      {phase === 'ready' && <button type="button" className="primary" onClick={onApply} disabled={sessionRunning !== false}>Atualizar</button>}
      {failed && latest && <button type="button" onClick={onPrepare}><RotateCcw size={16} aria-hidden="true" />Tentar de novo</button>}
      {!busy && <button type="button" className="ghost update-close" onClick={onDismiss} aria-label="Fechar aviso"><X size={14} aria-hidden /></button>}
    </div>
  </section>;
}
