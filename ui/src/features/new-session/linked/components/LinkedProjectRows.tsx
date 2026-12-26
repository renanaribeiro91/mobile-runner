import { useState } from 'react';
import type { LinkedProjects } from '../hooks/use-linked-projects';
import { SHOWN } from '../constants/linked-project-rows.constants.ts';
import { LinkedProjectRow } from './LinkedProjectRow';

/** Where each address the project requires comes from: the published one, or another project of the person, in the version chosen. */
export function LinkedProjectRows({ linked, onReread }: { linked: LinkedProjects; onReread: () => void }) {
  const [all, setAll] = useState(false);
  return <fieldset className="link-rows" aria-label="Projetos ligados"><legend>Projetos ligados</legend>
    {(all ? linked.rows : linked.rows.slice(0, SHOWN)).map(row => <LinkedProjectRow key={row.name} row={row} linked={linked} onReread={onReread} />)}
    {linked.rows.length > SHOWN && !all && <button type="button" className="link" onClick={() => setAll(true)}>Ver todos ({linked.rows.length})</button>}
  </fieldset>;
}
