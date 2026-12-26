import { useMemo, type MouseEvent } from 'react';
import { guideContent } from '../../content/model/guide-content';
import { markdownToHtml } from '../../content/model/guide-html';
import { guideClick } from '../model/guide-click';

/** The guide itself, from its Markdown. */
export function GuideText({ file, onOpen, onCopy }: { file: string; onOpen: (file: string, anchor?: string) => void; onCopy: (text: string) => void }) {
  const html = useMemo(() => markdownToHtml(guideContent[file] ?? '# Guia indisponível', file), [file]);
  function clicked(event: MouseEvent<HTMLElement>) {
    const asked = guideClick(event.target);
    if (asked?.kind === 'copy') onCopy(asked.text);
    if (asked?.kind === 'guide') { event.preventDefault(); onOpen(asked.file, asked.anchor); }
  }
  // biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents lint/security/noDangerouslySetInnerHtml: delegated click for the native <a>/<button> inside, which already handle the keyboard; the HTML comes from the repo's own docs with raw HTML escaped by markdownToHtml.
  return <div className="help-markdown" onClick={clicked} dangerouslySetInnerHTML={{ __html: html }} />;
}
