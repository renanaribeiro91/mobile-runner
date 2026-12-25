import type { AccessGroup, GrantFailure } from '../model/access.types';
import { AccessGroupView } from './AccessGroupView';
import { NO_PHONE, UNREAD } from '../model/agents.constants';
import { Step } from './Step';

const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

type Props = { groups: AccessGroup[]; missing: number; accessUnread: boolean; granting: string; grantFailure: GrantFailure | null; onGrant: (id: string) => void };

export function AccessStep({ groups, missing, accessUnread, granting, grantFailure, onGrant }: Props) {
  const accessDone = !accessUnread && missing === 0;
  return <Step name="Acessos no Mac e nos aparelhos" marker={accessDone ? '✓' : '3'} tone={accessUnread ? undefined : accessDone ? 'ok' : 'warn'}
    description="Permissões que o Mac e cada celular precisam para o agente instalar, ver e tocar no app. O Runner confere sozinho enquanto esta aba está aberta."
    badge={<span className="badge" data-tone={accessUnread ? undefined : accessDone ? 'ok' : 'warn'}>{accessUnread ? 'Não conferido' : accessDone ? 'Tudo liberado' : plural(missing, 'falta', 'faltam')}</span>}>
    {accessUnread ? <p className="hint">{UNREAD}</p> : groups.map(group => <AccessGroupView key={group.id} group={group} granting={granting} grantFailure={grantFailure} onGrant={onGrant} />)}
    {!accessUnread && groups.every(group => group.id === 'computer') && <div className="access-group"><h3>Nenhum celular conectado</h3><p className="hint">{NO_PHONE}</p></div>}
  </Step>;
}
