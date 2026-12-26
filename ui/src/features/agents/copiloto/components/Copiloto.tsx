import { invoke } from '../../../../shared/runner/model/runner';
import { useState } from 'react';
import { Download, Trash2 } from 'lucide-react';
import { explain } from '../../../../shared/runner/model/runner-error';
import { BusyText, useBusy } from '../../../../shared/feedback/components/busy';
import { copilotoAgents, copilotoSkills } from '../model/agent-catalog';
import type { CatalogEntry } from '../types/agent-catalog.types';
import { Step } from '../../overview/components/Step';
import type { CopilotoState } from '../types/copiloto.types';

const labels: Record<CopilotoState['state'], { text: string; tone?: 'ok' | 'warn' }> = {
  'not-installed': { text: 'Não instalado' },
  installed: { text: 'Instalado', tone: 'ok' },
  updating: { text: 'Atualizando' },
  unknown: { text: 'Não conferido', tone: 'warn' },
};

const Card = ({ entry, agent = false }: { entry: CatalogEntry; agent?: boolean }) => <li className="agent-skill" data-agent={agent || undefined}><strong>{entry.title}</strong><span className="hint">{entry.text}</span></li>;

/** The optional Runner Copiloto plugin for Claude: its agent and skills are always listed; only the badge and the action follow its state. */
export function Copiloto({ copiloto, usable, marker, onChange }: { copiloto: CopilotoState; usable: boolean; marker: string; onChange(state: CopilotoState): void }) {
  const [failure, setFailure] = useState('');
  const { busy, run } = useBusy();

  const change = (channel: 'copiloto.install' | 'copiloto.remove') => run(async () => {
    setFailure('');
    try { onChange(await invoke(channel, {}) as CopilotoState); }
    catch (error) { setFailure(explain(error)); }
  });

  const available = usable && copiloto.available;
  const label = available ? labels[copiloto.state] : { text: 'Indisponível' };
  const working = busy || copiloto.state === 'updating';
  return <Step name="Runner Copiloto" marker={copiloto.state === 'installed' && available ? '✓' : marker} tone={copiloto.state === 'installed' && available ? 'ok' : undefined} optional
    description="Ensina o Claude Code a trabalhar com o Runner como um especialista: escolhe o caminho certo para cada pedido e só dá algo por pronto com prova."
    badge={<span className="badge" data-tone={label.tone}>{label.text}</span>}
    action={available && copiloto.state === 'not-installed' ? <button type="button" className="primary" disabled={working} aria-busy={working} onClick={() => { void change('copiloto.install'); }}>
        {busy ? <BusyText busy idle="" working="Instalando…" /> : <><Download size={16} aria-hidden="true" />Instalar</>}</button>
      : available && copiloto.state === 'installed' ? <button type="button" disabled={working} aria-busy={working} onClick={() => { void change('copiloto.remove'); }}>
        {busy ? <BusyText busy idle="" working="Removendo…" /> : <><Trash2 size={16} aria-hidden="true" />Remover</>}</button>
      : available && copiloto.state === 'updating' ? <button type="button" disabled aria-busy="true"><BusyText busy idle="" working="Atualizando…" /></button> : undefined}
    alert={failure ? <p role="alert">{failure}</p> : !available ? <p className="hint">Precisa do Claude Code instalado.</p> : undefined}>
    <ul className="agent-list agent-skills">
      {Object.values(copilotoAgents).map(entry => <Card key={entry.title} entry={entry} agent />)}
      {Object.values(copilotoSkills).map(entry => <Card key={entry.title} entry={entry} />)}
    </ul>
  </Step>;
}
