import { ArrowDown, ArrowUp } from 'lucide-react';
import { nextSort } from '../model/log-sort';
import type { Sort } from '../model/log-sort.types';

function SortHead({ id, label, sort, onSort, className }: { id: Sort['key']; label: string; sort: Sort; onSort: (next: Sort) => void; className?: string }) {
  const on = sort.key === id;
  const Arrow = sort.dir === 'desc' ? ArrowDown : ArrowUp;
  const state = on ? (sort.dir === 'asc' ? ', crescente' : ', decrescente') : '';
  return <span className={className}><button type="button" className="log-sort" aria-label={`Ordenar por ${label.toLowerCase()}${state}`} title={`Ordenar por ${label.toLowerCase()}`} onClick={() => onSort(nextSort(sort, id))}>{label}{on && <Arrow size={12} aria-hidden="true" />}</button></span>;
}

/** The columns of the list; the network ones are there while it shows requests. */
export function LogTableHead({ net, sort, onSort }: { net: boolean; sort: Sort; onSort: (next: Sort) => void }) {
  return <div className="log-head" data-testid="log-head">
    <SortHead id="time" label="Hora" sort={sort} onSort={onSort} />
    <span>Nível</span><span>Origem</span>
    {net ? <>
      <span className="col-method">Método</span><span>Mensagem</span><span className="log-num">Status</span>
      <SortHead id="duration" label="Duração (ms)" sort={sort} onSort={onSort} className="log-num col-ms" /><span className="log-num col-size">Tamanho</span>
    </> : <><span>Mensagem</span><span /></>}
  </div>;
}
