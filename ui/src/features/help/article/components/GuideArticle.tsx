import type { RefObject } from 'react';
import type { Guide } from '../../content/types/guides.types';
import { HelpPager } from '../../pager/components/HelpPager';
import { useCopyExample } from '../hooks/use-copy-example';
import { CopyStatus } from './CopyStatus';
import { GuideText } from './GuideText';
import { GuideTop } from './GuideTop';

/** The guide open, from its place in the index to the next one of the list. */
export function GuideArticle({ ref, guide, guides, onSelect, onNavigate }: { ref: RefObject<HTMLElement | null>; guide?: Guide; guides: Guide[]; onSelect: (file: string, anchor?: string) => void; onNavigate: (page: string) => void }) {
  const { result, copy } = useCopyExample(guide?.file ?? '');
  return <article ref={ref} className="help-article" aria-label={guide?.title ?? 'Guias'}>
    {guide ? <>
      <GuideTop guide={guide} onNavigate={onNavigate} />
      <GuideText file={guide.file} onOpen={onSelect} onCopy={text => { void copy(text); }} />
      <CopyStatus result={result} />
      <HelpPager guides={guides} index={guides.indexOf(guide)} onSelect={file => onSelect(file)} />
    </> : <p role="status">Tente outro termo de busca.</p>}
  </article>;
}
