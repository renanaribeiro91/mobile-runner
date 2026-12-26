import { useCallback, useState, type KeyboardEvent } from 'react';
import type { Item, Line } from '../../../reading/types/log-model.types';

/** The line shown in the side panel, picked with a click and walked with the arrows. `reveal` brings the item at that position into view. */
export function useLogSelection(items: Item[], reveal: (index: number) => void) {
  // Kept as it was when picked, so more lines arriving never change it.
  const [selected, setSelected] = useState<Line | null>(null);
  const pick = useCallback((line: Line) => setSelected(current => current?.key === line.key ? null : line), []);
  function move(delta: number) {
    const lineItems = items.filter((item): item is Extract<Item, { kind: 'line' }> => item.kind === 'line');
    const at = lineItems.findIndex(item => item.key === selected?.key);
    const next = lineItems[at + delta];
    if (!next) return;
    setSelected(next.line);
    reveal(items.indexOf(next));
  }
  function keyboard(event: KeyboardEvent) {
    if (!selected) return;
    if (event.key === 'Escape') { event.preventDefault(); setSelected(null); return; }
    if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && !(event.target as HTMLElement).closest('input, textarea, select, [role="separator"]')) { event.preventDefault(); move(event.key === 'ArrowDown' ? 1 : -1); }
  }
  return { selected, pick, keyboard, close: () => setSelected(null) };
}
