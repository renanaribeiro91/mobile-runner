import { BusyText } from '../../../../shared/feedback/components/BusyText';
import { stateLabels } from '../model/agent-commands';
import { Step } from '../../overview/components/Step';
import type { Props } from '../types/connection-step.types';
import { actions } from '../constants/connection-actions.constants';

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
