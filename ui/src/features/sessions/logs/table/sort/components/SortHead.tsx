import { ArrowDown, ArrowUp } from 'lucide-react';
import { nextSort } from '../model/log-sort';
import type { Sort } from '../types/log-sort.types';

export function SortHead({ id, label, sort, onSort, className }: { id: Sort['key']; label: string; sort: Sort; onSort: (next: Sort) => void; className?: string }) {
  const on = sort.key === id;
  const Arrow = sort.dir === 'desc' ? ArrowDown : ArrowUp;
  const state = on ? (sort.dir === 'asc' ? ', crescente' : ', decrescente') : '';
  return <span className={className}><button type="button" className="log-sort" aria-label={`Ordenar por ${label.toLowerCase()}${state}`} title={`Ordenar por ${label.toLowerCase()}`} onClick={() => onSort(nextSort(sort, id))}>{label}{on && <Arrow size={12} aria-hidden="true" />}</button></span>;
}
