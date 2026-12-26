import type { KeyboardEvent } from 'react';
import { guideMatches } from '../../content/model/guide-content';
import { groups } from '../../content/constants/guides.constants';

/** The arrows, Home and End walk the list of guides. */
function onIndexKeyDown(event: KeyboardEvent<HTMLElement>) {
  if (!['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key) || !(event.target instanceof HTMLButtonElement)) return;
  const entries = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('button[data-help-item]'));
  const current = entries.indexOf(event.target);
  if (current < 0) return;
  event.preventDefault();
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? entries.length - 1
    : (current + (event.key === 'ArrowDown' ? 1 : -1) + entries.length) % entries.length;
  entries[next]?.focus();
}

/** The guides by group, only those the search finds. */
export function HelpIndex({ search, active, empty, onSelect }: { search: string; active?: string; empty: boolean; onSelect: (file: string) => void }) {
  return <nav className="help-index" aria-label="Índice da documentação" onKeyDown={onIndexKeyDown}>
    {groups.map(group => {
      const items = group.guides.filter(guide => guideMatches(guide, search));
      return items.length > 0 && <div className="help-index-group" key={group.title}>
        <h2>{group.title}</h2>
        {items.map(guide => <button key={guide.file} type="button" data-help-item
          aria-current={active === guide.file ? 'page' : undefined} onClick={() => onSelect(guide.file)}>
          {guide.title}</button>)}
      </div>;
    })}
    {empty && <p className="help-empty">Nenhum guia encontrado.</p>}
  </nav>;
}
