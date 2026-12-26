import type { GuideClick } from '../types/help-article.types';

/** What a click inside the guide's text asks for: another guide, or copying the example beside the button. */
export function guideClick(target: EventTarget): GuideClick | null {
  if (!(target instanceof Element)) return null;
  const link = target.closest<HTMLAnchorElement>('a[data-help-guide]')?.dataset;
  if (link?.helpGuide) return { kind: 'guide', file: link.helpGuide, anchor: link.helpAnchor };
  const copy = target.closest<HTMLButtonElement>('button[data-help-copy]')?.dataset.helpCopy;
  return copy ? { kind: 'copy', text: decodeURIComponent(copy) } : null;
}
