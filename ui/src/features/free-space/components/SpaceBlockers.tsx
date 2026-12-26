import { ITEMS } from '../constants/usage.constants.ts';
import { blockedText, sized, sum } from '../model/usage';
import type { Usage } from '../types/free-space.types';

/** The sessions that hold what could be cleared, and what frees up when they stop. */
export function SpaceBlockers({ usage: { groups, holders, installing }, labels, onOpenSessions }: { usage: Usage; labels: Record<string, string>; onOpenSessions?: () => void }) {
  const waiting = ITEMS.filter(item => sum(item, groups, 'freed') === 0 && item.groups.some(group => sized(groups[group])?.blocked === 'live-session') && sum(item, groups, 'bytes') > 0);
  if (!waiting.length) return null;
  return <div className="notice" data-tone="warn" role="status" data-testid="free-space-blockers"><span>{blockedText(holders, labels, installing)} {new Intl.ListFormat('pt-BR').format(waiting.map(item => item.name))} {waiting.length === 1 ? 'fica disponível' : 'ficam disponíveis'} quando {holders.length === 1 ? 'ela parar' : 'elas pararem'}.</span>
    {onOpenSessions && <button type="button" onClick={onOpenSessions}>Ver sessões</button>}</div>;
}
