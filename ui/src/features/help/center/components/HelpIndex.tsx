import { guideMatches } from '../../content/model/guide-content';
import { groups } from '../../content/constants/guides.constants';
import { onIndexKeyDown } from '../model/index-keys';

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
