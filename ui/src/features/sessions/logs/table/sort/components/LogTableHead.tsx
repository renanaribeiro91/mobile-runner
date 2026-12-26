import type { Sort } from '../types/log-sort.types';
import { SortHead } from './SortHead';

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
