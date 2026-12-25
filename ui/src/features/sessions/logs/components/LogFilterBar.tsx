import { EyeOff, FilterX, ListFilter, X } from 'lucide-react';
import { Hint } from '../../../../shared/components/hint';
import { LevelMark, OriginIcon } from '../../../../shared/components/icons';
import { facetShown, shortChannelLabels } from '../model/log-labels.constants';
import { bridgeLine, facetLabels, levels, quietChannels, type LogEvent } from '../model/log-model';
import type { LogFilters } from '../hooks/use-log-filters';

const QUIET_HINT = 'Para não poluir a leitura, duas fontes que registram o tempo todo ficam ocultas: o log do sistema do aparelho (Nativo) e as chamadas de plugin do Capacitor no App, as linhas “native” e “result” de cada plugin. Os erros delas aparecem sempre. Para ver tudo, marque Nativo ou App, escolha um nível ou busque um texto. Salvar logs leva tudo.';

const Chip = ({ kind, id, text, count, on, onToggle }: { kind: 'level' | 'origin'; id: string; text: string; count: number; on: boolean; onToggle: (id: string) => void }) =>
  <button type="button" className="chip" aria-pressed={on} onClick={() => onToggle(id)}>{kind === 'level' ? <LevelMark level={id} /> : <OriginIcon origin={id} />}{text}<span className="count">{count}</span></button>;

/** The filters of the list: each level and origin that appeared, and the details picked in an event. */
export function LogFilterBar({ filters, events }: { filters: LogFilters; events: LogEvent[] }) {
  const { present, levelSel, originSel, facets, origins, counts } = filters;
  if (!present.levels.size && !originSel.size && !facets.length) return null;
  return <><div className="log-filters">
    <fieldset className="chip-set"><legend className="sr-only">Nível</legend>{levels.filter(([id]) => present.levels.has(id) || levelSel.has(id)).map(([id, text]) => <Chip key={id} kind="level" id={id} text={text} count={counts.levels[id]} on={levelSel.has(id)} onToggle={filters.toggleLevel} />)}</fieldset>
    {(origins.length > 1 || originSel.size > 0) && <fieldset className="chip-set"><legend className="sr-only">Origem</legend>{origins.map(id => <Chip key={id} kind="origin" id={id} text={shortChannelLabels[id]} count={counts.origins[id]} on={originSel.has(id)} onToggle={filters.toggleOrigin} />)}
      {(origins.some(id => quietChannels.has(id)) || events.some(bridgeLine)) && <Hint label="Linhas ocultas" text={QUIET_HINT} />}</fieldset>}
    {facets.length > 0 && <ul className="chip-set facet-chips" aria-label="Filtros do detalhe">{facets.map(facet => <li key={`${facet.key}-${facet.value}-${facet.mode}`}><button type="button" className="chip" data-mode={facet.mode} aria-label={`Remover filtro: ${facet.mode === 'only' ? 'só' : 'sem'} ${facetLabels[facet.key]} ${facet.value}`} onClick={() => filters.removeFacet(facet)}>
      {facet.mode === 'only' ? <ListFilter size={14} aria-hidden="true" /> : <EyeOff size={14} aria-hidden="true" />}{facet.mode === 'only' ? 'Só' : 'Sem'} {facetLabels[facet.key]}: {facetShown(facet)}<X size={12} aria-hidden="true" /></button></li>)}</ul>}
    {filters.filtered && <button type="button" className="link" onClick={filters.clear}><FilterX size={14} aria-hidden="true" />Limpar filtros</button>}
  </div>
    {(present.levels.size > 0 || originSel.size > 0) && <p className="sr-only" data-testid="log-summary">{filters.summary}</p>}</>;
}
