import { useRef } from 'react';
import { GuideArticle } from '../../article/components/GuideArticle';
import { useGuideSelection } from '../hooks/use-guide-selection';
import type { AskedGuide } from '../types/help.types';
import { HelpIndex } from './HelpIndex';
import { HelpSearch } from './HelpSearch';
import '../styles/help.css';

/** The guides of the Runner: the search, the index and the one being read. */
export function HelpCenter({ onNavigate, open }: { onNavigate(page: string): void; open?: AskedGuide }) {
  const article = useRef<HTMLElement>(null);
  const { visible, active, search, setSearch, select } = useGuideSelection(article, open);
  return <div className="help-center">
    <header className="help-header"><HelpSearch value={search} onChange={setSearch} /></header>
    <div className="help-layout">
      <HelpIndex search={search} active={active?.file} empty={visible.length === 0} onSelect={file => select(file)} />
      <GuideArticle ref={article} guide={active} guides={visible} onSelect={select} onNavigate={onNavigate} />
    </div>
  </div>;
}
