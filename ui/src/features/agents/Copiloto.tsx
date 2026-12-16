import { useCallback, useEffect, useRef, useState } from 'react';
import { Download, Sparkles, Trash2 } from 'lucide-react';
import { errorOf, messageFor } from '../../runner-error';
import { BusyText, useBusy } from '../busy';

type CopilotoState = { available: boolean; state: 'not-installed' | 'installed' | 'updating' | 'unknown'; version?: string };

const REFRESH_MS = 5000;
const labels: Record<CopilotoState['state'], { text: string; tone?: 'ok' | 'warn' }> = {
  'not-installed': { text: 'Não instalado' },
  installed: { text: 'Instalado', tone: 'ok' },
  updating: { text: 'Atualizando', tone: 'warn' },
  unknown: { text: 'Não foi possível conferir agora', tone: 'warn' },
};

/** The optional Runner Copiloto plugin for Claude: one line on what it improves, Instalar and Remover. */
export function Copiloto() {
  const [copiloto, setCopiloto] = useState<CopilotoState | null>(null);
  const [failure, setFailure] = useState('');
  const { busy, run } = useBusy();
  const checking = useRef(false);

  const refresh = useCallback(async () => {
    if (document.visibilityState !== 'visible' || checking.current) return;
    checking.current = true;
    try { setCopiloto(await window.runner.invoke('copiloto.status', {}) as CopilotoState); } catch { /* the next round tries again */ } finally { checking.current = false; }
  }, []);

  useEffect(() => {
    void refresh();
    const timer = setInterval(() => { void refresh(); }, REFRESH_MS);
    document.addEventListener('visibilitychange', refresh);
    return () => { clearInterval(timer); document.removeEventListener('visibilitychange', refresh); };
  }, [refresh]);

  const change = (channel: 'copiloto.install' | 'copiloto.remove') => run(async () => {
    setFailure('');
    try { setCopiloto(await window.runner.invoke(channel, {}) as CopilotoState); }
    catch (error) { const { code, reason } = errorOf(error); setFailure(reason ? `${messageFor(code)} (${reason})` : messageFor(code)); }
  });

  if (!copiloto?.available) return null;
  const label = labels[copiloto.state];
  const working = busy || copiloto.state === 'updating';
  return <section aria-label="Runner Copiloto">
    <div className="row">
      <Sparkles size={20} aria-hidden="true" />
      <div className="row-main"><strong>Runner Copiloto</strong>
        <span>Faz o Claude investigar, validar e corrigir com prova do Runner, sem dar nada como pronto sem evidência.</span>
        {failure && <span role="alert">{failure}</span>}</div>
      <span className="badge" data-tone={label.tone}>{label.text}</span>
      {copiloto.state === 'not-installed' && <button type="button" className="primary" disabled={working} aria-busy={working} onClick={() => { void change('copiloto.install'); }}>
        {busy ? <BusyText busy idle="" working="Instalando…" /> : <><Download size={16} aria-hidden="true" />Instalar</>}</button>}
      {copiloto.state === 'installed' && <button type="button" disabled={working} aria-busy={working} onClick={() => { void change('copiloto.remove'); }}>
        {busy ? <BusyText busy idle="" working="Removendo…" /> : <><Trash2 size={16} aria-hidden="true" />Remover</>}</button>}
    </div>
  </section>;
}
