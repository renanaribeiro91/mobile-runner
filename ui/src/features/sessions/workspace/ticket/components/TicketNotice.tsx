import { FolderOpen, X } from 'lucide-react';
import { revealFile } from '../../../../../shared/saved-file/components/saved-file';
import { iconSize } from '../../../../../shared/icons/components/icons';
import { SessionNotice } from '../../notices/components/SessionNotice';
import type { useTicket } from '../hooks/use-ticket';

const kindOf = (name: string) => name.includes('/') ? name.slice(0, name.indexOf('/') + 1) : name;
const listOf = (names: string[]) => new Intl.ListFormat('pt-BR').format([...new Set(names.map(kindOf))]);

/** The folder for the ticket is ready: what to attach, what stays in the team, and where it is. */
export function TicketNotice({ ticket, busy, failure, close }: Pick<ReturnType<typeof useTicket>, 'ticket' | 'busy' | 'failure' | 'close'>) {
  if (busy) return <SessionNotice tone="info">Juntando as evidências…</SessionNotice>;
  const dismiss = <button type="button" className="ghost icon" aria-label="Fechar aviso" onClick={close}><X size={iconSize.md} aria-hidden="true" /></button>;
  if (failure) return <SessionNotice tone="danger" title="As evidências não foram juntadas" action={dismiss} alert>{failure}</SessionNotice>;
  if (!ticket) return null;
  return <SessionNotice tone="info" testId="ticket-notice" title={ticket.copied ? 'Texto do ticket copiado' : 'Evidências juntadas'}
    action={<><button type="button" onClick={() => revealFile(ticket.file)}><FolderOpen size={iconSize.md} aria-hidden="true" />Mostrar na pasta</button>{dismiss}</>}>
    {ticket.copied ? 'Cole no ticket. ' : 'O texto está em ticket.md. '}Anexe {listOf(ticket.attach)}. Não anexe {listOf(ticket.internal)}: trazem as chamadas completas do app, com tokens e dados pessoais.
  </SessionNotice>;
}
