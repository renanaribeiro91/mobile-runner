import { useEffect, useState, type ReactNode } from 'react';
import { AlertTriangle, CheckCircle2, Download, Loader2, RotateCcw, X } from 'lucide-react';
import { messageFor } from '../../runner-error';
import { LIVE_STATES } from '../../../../src/shared/domain/session-states.mjs';
import './updates.css';

export type UpdateStep = 'download' | 'dependencies' | 'build' | 'ready';

/** `phase` drives the banner; the coordinator maps update.check/prepare/apply and update.progress onto it. */
export type UpdateStatus = {
  phase: 'idle' | 'available' | 'preparing' | 'ready' | 'applying' | 'applied' | 'error';
  current?: string;
  latest?: string;
  notes?: string;
  step?: UpdateStep;
  /** The person pressed Atualizar: once the version is ready it is applied without a second click. */
  wantsApply?: boolean;
  /** Already translated message (PT-BR) for phase 'error'. */
  error?: string;
};

export type UpdateBannerProps = {
  status: UpdateStatus;
  onPrepare: () => void;
  onApply: () => void;
  onDismiss: () => void;
};

const stepLabel: Record<UpdateStep, string> = {
  download: 'Baixando a nova versão…',
  dependencies: 'Preparando os arquivos necessários…',
  build: 'Preparando o aplicativo…',
  ready: 'Finalizando…',
};

/** Applying is refused while a session runs, so the banner asks before the click instead of after. */
function useSessionRunning(enabled: boolean) {
  const [running, setRunning] = useState<boolean | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const refresh = () => {
      window.runner.invoke('session.list', {}).then(result => {
        if (active && Array.isArray(result)) setRunning(result.some(item => LIVE_STATES.has((item as { state?: string })?.state ?? '')));
      }, () => {});
    };
    refresh();
    const unsubscribe = window.runner.on(message => { if (message.event?.startsWith('session.')) refresh(); });
    return () => { active = false; unsubscribe(); };
  }, [enabled]);
  return enabled ? running : null;
}

export function UpdateBanner({ status, onPrepare, onApply, onDismiss }: UpdateBannerProps) {
  const { phase, current, latest, notes, step, error } = status;
  const sessionRunning = useSessionRunning(phase === 'ready');
  // biome-ignore lint/correctness/useExhaustiveDependencies: applies once, when the ready version meets a machine with no session running.
  useEffect(() => { if (phase === 'ready' && status.wantsApply && sessionRunning === false) onApply(); }, [phase, status.wantsApply, sessionRunning]);
  if (phase === 'idle') return null;
  const busy = phase === 'preparing' || phase === 'applying';
  // Only the items: the version line and the section headings are layout, not changes.
  const items = (notes ?? '').split('\n').map(line => /^\s*[-*+]\s+(.+)$/.exec(line)?.[1].trim()).filter((line): line is string => Boolean(line));
  const changes = items.slice(0, 8);

  let icon = <Download size={18} aria-hidden />;
  let text = '';
  let actions: ReactNode = null;

  if (phase === 'available') {
    text = `Nova versão ${latest} disponível.`;
    actions = <button type="button" className="primary" onClick={onPrepare}><Download size={16} aria-hidden="true" />Atualizar</button>;
  } else if (phase === 'preparing') {
    icon = <Loader2 size={18} className="update-spin" aria-hidden />;
    text = `Preparando a versão ${latest}… ${step ? stepLabel[step] : ''}`.trim();
  } else if (phase === 'ready') {
    icon = <CheckCircle2 size={18} aria-hidden />;
    text = sessionRunning
      ? `A versão ${latest} está pronta. Pare as sessões em andamento para atualizar.`
      : `A versão ${latest} está pronta.`;
    actions = <button type="button" className="primary" onClick={onApply} disabled={sessionRunning !== false}>Atualizar</button>;
  } else if (phase === 'applying') {
    icon = <Loader2 size={18} className="update-spin" aria-hidden />;
    text = 'Atualizando… o Runner vai reiniciar.';
  } else if (phase === 'applied') {
    icon = <CheckCircle2 size={18} aria-hidden />;
    text = `Atualizado para a versão ${current}.`;
  } else if (phase === 'error') {
    icon = <AlertTriangle size={18} aria-hidden />;
    text = error ?? messageFor('CORE_FAILURE');
    actions = latest ? <button type="button" onClick={onPrepare}><RotateCcw size={16} aria-hidden="true" />Tentar de novo</button> : null;
  }

  return (
    <section className={`notice update-banner update-${phase}`} data-tone={phase === 'error' ? undefined : 'ok'} role={phase === 'error' ? 'alert' : 'status'} aria-live="polite" aria-busy={busy}>
      <span className="update-icon">{icon}</span>
      <div className="update-body">
        <p>{text}</p>
        {changes.length > 0 && phase === 'available' && <details><summary>O que mudou</summary><ul>{changes.map(line => <li key={line}>{line}</li>)}</ul>{items.length > changes.length && <p className="hint">E mais {items.length - changes.length} {items.length - changes.length === 1 ? 'mudança' : 'mudanças'}.</p>}</details>}
      </div>
      <div className="update-actions">
        {actions}
        {!busy && <button type="button" className="ghost update-close" onClick={onDismiss} aria-label="Fechar aviso"><X size={14} aria-hidden /></button>}
      </div>
    </section>
  );
}
