import { terminalStates } from '../../../shared/state/model/status';
import type { Listed } from '../types/session-selection.types';

/**
 * Which item is open after a new list. A session that just appeared is the one the person started: it is shown; on the first load a live one is preferred.
 * `wanted` (asked by another screen, not listed yet) wins over both, and an install is never lost to a list of sessions.
 */
export function nextSelection({ items, known, wanted, installIds, selected }: { items: Listed[]; known: ReadonlySet<string> | null; wanted: string; installIds: ReadonlySet<string>; selected: string }) {
  const fresh = known ? items.find(item => !known.has(item.id)) : items.find(item => !terminalStates.has(item.state));
  return wanted || (fresh?.id ?? (items.some(item => item.id === selected) || installIds.has(selected) ? selected : items[0]?.id ?? ''));
}
