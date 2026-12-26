import { ExternalLink } from 'lucide-react';
import { groups, pageLabels } from '../../content/constants/guides.constants';
import type { Guide } from '../../content/types/guides.types';

/** Where the guide sits and the way to the screen it talks about. */
export function GuideTop({ guide, onNavigate }: { guide: Guide; onNavigate: (page: string) => void }) {
  return <div className="help-article-top"><span>Ajuda / {groups.find(group => group.guides.includes(guide))?.title}</span>
    <button type="button" onClick={() => onNavigate(guide.page)}><ExternalLink size={16} aria-hidden="true" /> Ir para {pageLabels[guide.page]}</button></div>;
}
