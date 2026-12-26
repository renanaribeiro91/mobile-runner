import { UNREAD } from '../constants/agents.constants';
import { SHOWN } from '../constants/agent-summary.constants.ts';
import { missingText } from '../model/missing-text';
import type { Props } from '../types/agent-summary.types';

/** What is still missing for the agent to work, before the steps that solve it. */
export function AgentSummary({ connected, missing, accessUnread, failure }: Props) {
  const pending = [...connected ? [] : ['Conectar o Claude Code'], ...missing.map(({ group, entry }) => missingText(entry, group))];
  const state = pending.length ? { tone: 'warn', badge: 'Pendente', title: pending.length === 1 ? 'Falta 1 item' : `Faltam ${pending.length} itens` }
    : accessUnread ? { tone: undefined, badge: 'Não conferido', title: 'Acessos não conferidos' } : { tone: 'ok', badge: 'Pronto', title: 'Tudo pronto para o agente' };
  const details = [...pending.slice(0, SHOWN), ...accessUnread ? [UNREAD] : []].join('; ');
  return <section aria-label="Resumo" className="agent-summary">
    <div className="row">
      <span className="badge" data-tone={state.tone}>{state.badge}</span>
      <div className="row-main"><strong>{state.title}</strong>
        {details && <span>{details}{pending.length > SHOWN && ` e mais ${pending.length - SHOWN}`}</span>}</div>
    </div>
    {failure && <p role="alert">{failure}</p>}
  </section>;
}
