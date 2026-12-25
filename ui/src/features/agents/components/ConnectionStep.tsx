import { Plug, RefreshCw, Unplug, type LucideIcon } from 'lucide-react';
import { BusyText } from '../../../shared/components/busy';
import { stateLabels, type AgentState } from '../model/agent-commands';
import { Step } from './Step';

type Channel = 'agents.connect' | 'agents.disconnect';
const actions: Partial<Record<AgentState['state'], { channel: Channel; text: string; working: string; Icon: LucideIcon; primary?: boolean }>> = {
  'not-connected': { channel: 'agents.connect', text: 'Conectar', working: 'Conectando…', Icon: Plug, primary: true },
  outdated: { channel: 'agents.connect', text: 'Atualizar conexão', working: 'Atualizando…', Icon: RefreshCw, primary: true },
  connected: { channel: 'agents.disconnect', text: 'Desconectar', working: 'Desconectando…', Icon: Unplug },
};

type Props = { item: AgentState; inUse: boolean; working: boolean; failure: string; onChange: (agent: AgentState['agent'], channel: Channel) => void };

export function ConnectionStep({ item, inUse, working, failure, onChange }: Props) {
  const connected = item.state === 'connected', label = stateLabels[item.state], action = actions[item.state];
  return <Step name="Conectar o Claude Code" marker={connected ? '✓' : '1'} tone={connected ? 'ok' : 'warn'}
    description="Com a conexão, o Claude Code passa a rodar seus apps, ler a tela, ver logs e rede e tocar no app pelo Runner."
    badge={inUse ? <span className="badge" data-tone="accent" data-live role="status">Em uso</span> : <span className="badge" data-tone={label.tone}>{label.text}</span>}
    action={action ? <button type="button" className={action.primary ? 'primary' : undefined} disabled={working} aria-busy={working} onClick={() => onChange(item.agent, action.channel)}>
      {working ? <BusyText busy idle="" working={action.working} /> : <><action.Icon size={16} aria-hidden="true" />{action.text}</>}</button>
      : item.state === 'not-installed' && item.installUrl ? <a href={item.installUrl} target="_blank" rel="noreferrer">Ver como instalar</a> : undefined}
    alert={failure ? <p role="alert">{failure}</p> : undefined} />;
}
