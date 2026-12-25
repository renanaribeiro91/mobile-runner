import { CLEANUP_ITEMS, type CleanupItem } from '../../../../../src/shared/domain/values/disk-groups.mjs';
import { hostIsMac } from '../../../shared/model/platform-labels';
import type { Entry, Holder, Measure } from './free-space.types';

export const ITEMS = CLEANUP_ITEMS.filter(item => item.id !== 'iphone' || hostIsMac);
export const GROUP_IDS = ITEMS.flatMap(item => item.groups);

export const reasonOf = (code: string) => ['EPERM', 'EACCES'].includes(code) ? 'o sistema negou a permissão' : ['EBUSY', 'ENOTEMPTY'].includes(code) ? 'a pasta está em uso' : 'o sistema recusou';
export const nameOf = (group: string) => ITEMS.find(item => item.groups.includes(group))?.name ?? group;
export const blockedText = (holders: Holder[], names: Record<string, string>, installing: boolean) => {
  const list = (items: Holder[]) => new Intl.ListFormat('pt-BR').format(items.map(item => names[item.repositoryId ?? '']?.trim() || 'Projeto'));
  const running = holders.filter(item => !item.uncertain), unsure = holders.filter(item => item.uncertain);
  return [running.length ? `Em andamento: ${list(running)}.` : '', unsure.length ? `Sem confirmar que parou: ${list(unsure)}.` : '', holders.length ? '' : installing ? 'Há uma instalação em andamento.' : 'Há uma sessão em andamento.'].filter(Boolean).join(' ');
};
export const sized = (measure: Measure | undefined): Entry | undefined => measure && 'bytes' in measure ? measure : undefined;
export const sum = (item: CleanupItem, usage: Record<string, Measure>, field: 'bytes' | 'freed') => item.groups.reduce((total, group) => total + (sized(usage[group])?.[field] ?? 0), 0);
