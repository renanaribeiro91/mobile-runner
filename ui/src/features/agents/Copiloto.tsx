import { useState } from 'react';
import { Download, Sparkles, Trash2 } from 'lucide-react';
import { explain } from '../../runner-error';
import { BusyText, useBusy } from '../busy';

export type CopilotoState = { available: boolean; state: 'not-installed' | 'installed' | 'updating' | 'unknown'; version?: string };

const labels: Record<CopilotoState['state'], { text: string; tone?: 'ok' | 'warn' }> = {
  'not-installed': { text: 'Não instalado' },
  installed: { text: 'Instalado', tone: 'ok' },
  updating: { text: 'Atualizando', tone: 'warn' },
  unknown: { text: 'Não foi possível conferir agora', tone: 'warn' },
};

/** The optional Runner Copiloto plugin for Claude: one line on what it improves, Instalar and Remover. The page reads its state with the rest of the tab. */
export function Copiloto({ copiloto, onChange }: { copiloto: CopilotoState; onChange(state: CopilotoState): void }) {
  const [failure, setFailure] = useState('');
  const { busy, run } = useBusy();

  const change = (channel: 'copiloto.install' | 'copiloto.remove') => run(async () => {
    setFailure('');
    try { onChange(await window.runner.invoke(channel, {}) as CopilotoState); }
    catch (error) { setFailure(explain(error)); }
  });

  if (!copiloto.available) return null;
  const label = labels[copiloto.state];
  const working = busy || copiloto.state === 'updating';
  return <section aria-label="Runner Copiloto">
    <div className="row">
      <Sparkles size={20} aria-hidden="true" />
      <div className="row-main"><strong>Runner Copiloto</strong>
        <span>Faz o agente investigar, validar e corrigir com prova do Runner, sem dar nada como pronto sem evidência.</span>
        {failure && <span role="alert">{failure}</span>}</div>
      <span className="badge" data-tone={label.tone}>{label.text}</span>
      {copiloto.state === 'not-installed' && <button type="button" className="primary" disabled={working} aria-busy={working} onClick={() => { void change('copiloto.install'); }}>
        {busy ? <BusyText busy idle="" working="Instalando…" /> : <><Download size={16} aria-hidden="true" />Instalar</>}</button>}
      {copiloto.state === 'installed' && <button type="button" disabled={working} aria-busy={working} onClick={() => { void change('copiloto.remove'); }}>
        {busy ? <BusyText busy idle="" working="Removendo…" /> : <><Trash2 size={16} aria-hidden="true" />Remover</>}</button>}
    </div>
  </section>;
}
