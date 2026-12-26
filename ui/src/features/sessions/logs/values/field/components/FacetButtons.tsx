import { useContext } from 'react';
import { EyeOff, ListFilter } from 'lucide-react';
import type { FacetKey } from '../../../reading/types/log-model.types';
import { FacetContext } from '../model/facet-context';

/** "Mostrar só isso" and "Esconder isso" for one field: each becomes a removable chip above the list. */
export function FacetButtons({ label, facet }: { label: string; facet: { key: FacetKey; value: string } }) {
  const apply = useContext(FacetContext);
  if (!apply || !facet.value) return null;
  return <fieldset className="log-actions"><legend className="sr-only">Filtrar por {label}</legend>
    <button type="button" className="ghost" aria-label={`Mostrar só ${label}: ${facet.value}`} title="Mostrar só isso" onClick={() => apply({ ...facet, mode: 'only' })}><ListFilter size={14} aria-hidden={true} /></button>
    <button type="button" className="ghost" aria-label={`Esconder ${label}: ${facet.value}`} title="Esconder isso" onClick={() => apply({ ...facet, mode: 'hide' })}><EyeOff size={14} aria-hidden={true} /></button>
  </fieldset>;
}
