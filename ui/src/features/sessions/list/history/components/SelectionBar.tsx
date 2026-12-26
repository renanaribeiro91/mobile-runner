import { Trash2 } from 'lucide-react';
import { iconSize } from '../../../../../shared/icons/constants/icons.constants';

/** The same bar above every list the person can clear: select all, and Excluir with the count once something is chosen. */
export function SelectionBar({ total, chosen, removing, onToggleAll, onRemove }: { total: number; chosen: number; removing: boolean; onToggleAll: () => void; onRemove: () => void }) {
  const all = total > 0 && chosen === total;
  return <div className="session-history-bar">
    <label className="check-line"><input type="checkbox" checked={all} ref={input => { if (input) input.indeterminate = chosen > 0 && !all; }} onChange={onToggleAll} />Selecionar todas</label>
    {chosen > 0 && <button type="button" className="danger" disabled={removing} onClick={onRemove}><Trash2 size={iconSize.md} aria-hidden="true" />{removing ? 'Excluindo…' : `Excluir (${chosen})`}</button>}
  </div>;
}
