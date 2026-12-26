import { useEffect, useState, type RefObject } from 'react';
import type { Place } from '../types/help.types';

/** A guide opens at its start, and a link to a topic opens at the topic; the place is a new object on every click, so the same link works twice. */
export function useGuidePlace(article: RefObject<HTMLElement | null>) {
  const [place, setPlace] = useState<Place | null>(null);
  useEffect(() => {
    if (!place) return;
    const heading = place.anchor ? article.current?.querySelector<HTMLElement>(`[id="ajuda-${CSS.escape(place.anchor)}"]`) : null;
    article.current?.parentElement?.querySelector('[data-help-item][aria-current]')?.scrollIntoView({ block: 'nearest' });
    (heading ?? article.current)?.scrollIntoView({ block: 'start' });
    heading?.focus({ preventScroll: true });
  }, [article, place]);
  return setPlace;
}
