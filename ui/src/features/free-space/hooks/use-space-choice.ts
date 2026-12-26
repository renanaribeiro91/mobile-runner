import { useState } from 'react';
import { ITEMS } from '../constants/usage.constants.ts';
import { sum } from '../model/usage';
import type { Usage } from '../types/free-space.types';
import { withItem } from '../../../shared/choice/model/marked-items';

/** What the person marked to clear, counting only what still has something to give back. */
export function useSpaceChoice(groups: Usage['groups']) {
  const [chosen, setChosen] = useState<ReadonlySet<string>>(() => new Set());
  const choose = (id: string, on: boolean) => setChosen(current => withItem(current, id, on));
  const picked = ITEMS.filter(item => chosen.has(item.id) && sum(item, groups, 'freed') > 0);
  return { chosen, choose, picked, total: picked.reduce((amount, item) => amount + sum(item, groups, 'freed'), 0) };
}
