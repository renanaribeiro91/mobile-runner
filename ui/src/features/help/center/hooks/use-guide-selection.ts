import { useState, type RefObject } from 'react';
import { guides } from '../../content/constants/guides.constants';
import { guideMatches } from '../../content/model/guide-content';
import type { AskedGuide } from '../types/help.types';
import { useGuidePlace } from './use-guide-place';

/** The guide being read and the search over the list. A guide another screen asked for opens once per request, whatever was being searched: after that the choice is the person's. */
export function useGuideSelection(article: RefObject<HTMLElement | null>, asked?: AskedGuide) {
  const [file, setFile] = useState(guides[0].file);
  const [search, setSearch] = useState('');
  const [answered, setAnswered] = useState(0);
  const setPlace = useGuidePlace(article);
  function select(next: string, anchor = '') { setFile(next); setPlace({ file: next, anchor }); setSearch(''); }
  if (asked && asked.request !== answered) {
    setAnswered(asked.request);
    if (guides.some(guide => guide.file === asked.file)) select(asked.file);
  }
  const visible = guides.filter(guide => guideMatches(guide, search));
  return { visible, active: visible.find(guide => guide.file === file) ?? visible[0], search, setSearch, select };
}
