import { ArrowLeft, ArrowRight } from 'lucide-react';
import type { Entry } from '../types/HelpPager.types';

/** The guide before and the one after, among those listed. */
export function HelpPager({ guides, index, onSelect }: { guides: Entry[]; index: number; onSelect: (file: string) => void }) {
  const previous = guides[index - 1], next = guides[index + 1];
  return <footer className="help-pager">
    <button type="button" aria-label={previous ? `Guia anterior: ${previous.title}` : undefined} disabled={index <= 0} onClick={() => onSelect(previous.file)}><ArrowLeft size={17} aria-hidden="true" /> <span>{previous?.title ?? 'Anterior'}</span></button>
    <button type="button" aria-label={next ? `Próximo guia: ${next.title}` : undefined} disabled={index >= guides.length - 1} onClick={() => onSelect(next.file)}><span>{next?.title ?? 'Próximo'}</span> <ArrowRight size={17} aria-hidden="true" /></button>
  </footer>;
}
