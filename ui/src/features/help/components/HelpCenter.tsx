import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink, Search } from 'lucide-react';
import { messageFor } from '../../../shared/runner/runner-error';
import { guideContent, guideMatches } from '../model/guide-content';
import { markdownToHtml } from '../model/guide-html';
import { groups, guides, pageLabels } from '../model/guides.constants';
import { useGuidePlace } from '../hooks/use-guide-place';
import '../styles/help.css';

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

export function HelpCenter({ onNavigate, open }: { onNavigate(page: string): void; open?: { file: string; request: number } }) {
  const [selectedFile, setSelectedFile] = useState(guides[0].file);
  useEffect(() => { if (open && guides.some(guide => guide.file === open.file)) setSelectedFile(open.file); }, [open]);
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState('');
  const article = useRef<HTMLElement>(null);
  const setPlace = useGuidePlace(article);
  const visible = guides.filter(guide => guideMatches(guide, search));
  const active = visible.find(guide => guide.file === selectedFile) ?? visible[0];
  const index = active ? visible.findIndex(guide => guide.file === active.file) : -1;

  const html = useMemo(() => active ? markdownToHtml(guideContent[active.file] ?? '# Guia indisponível', active.file) : '', [active]);

  function select(file: string, anchor = '') {
    setSelectedFile(file);
    setPlace({ file, anchor });
    setSearch('');
    setCopied('');
  }

  async function onContentClick(event: MouseEvent<HTMLElement>) {
    const target = event.target;
    if (!(target instanceof Element)) return;
    const link = target.closest<HTMLAnchorElement>('a[data-help-guide]');
    if (link?.dataset.helpGuide) {
      event.preventDefault();
      select(link.dataset.helpGuide, link.dataset.helpAnchor);
      return;
    }
    const copy = target.closest<HTMLButtonElement>('button[data-help-copy]');
    if (!copy?.dataset.helpCopy) return;
    const value = decodeURIComponent(copy.dataset.helpCopy);
    try {
      await navigator.clipboard.writeText(value);
      setCopied('Exemplo copiado.');
    } catch { setCopied(`${messageFor('CORE_FAILURE')} Selecione o texto e copie manualmente.`); }
  }

  return <div className="help-center">
    <header className="help-header">
      <label className="help-search"><Search size={18} aria-hidden="true" /><span className="help-sr-only">Buscar nos guias</span>
        <input type="search" placeholder="Buscar nos guias" value={search} onChange={event => setSearch(event.target.value)} />
      </label>
    </header>
    <div className="help-layout">
      <nav className="help-index" aria-label="Índice da documentação" onKeyDown={onIndexKeyDown}>
        {groups.map(group => {
          const items = group.guides.filter(guide => guideMatches(guide, search));
          return items.length > 0 && <div className="help-index-group" key={group.title}>
            <h2>{group.title}</h2>
            {items.map(guide => <button key={guide.file} type="button" data-help-item
              aria-current={active?.file === guide.file ? 'page' : undefined} onClick={() => select(guide.file)}>
              {guide.title}</button>)}
          </div>;
        })}
        {visible.length === 0 && <p className="help-empty">Nenhum guia encontrado.</p>}
      </nav>
      <article ref={article} className="help-article" aria-label={active?.title ?? 'Guias'}>
        {active ? <>
          <div className="help-article-top"><span>Ajuda / {groups.find(group => group.guides.includes(active))?.title}</span>
            <button type="button" onClick={() => onNavigate(active.page)}><ExternalLink size={16} aria-hidden="true" /> Ir para {pageLabels[active.page]}</button></div>
          {/* biome-ignore lint/a11y/noStaticElementInteractions lint/a11y/useKeyWithClickEvents lint/security/noDangerouslySetInnerHtml: delegated click for the native <a>/<button> inside, which already handle the keyboard; the HTML comes from the repo's own docs with raw HTML escaped by markdownToHtml. */}
          <div className="help-markdown" onClick={event => { void onContentClick(event); }} dangerouslySetInnerHTML={{ __html: html }} />
          <p className="help-copy-status" role="status">{copied === 'Exemplo copiado.' ? <Check size={15} aria-hidden="true" /> : copied ? <Copy size={15} aria-hidden="true" /> : null}{copied}</p>
          <footer className="help-pager">
            <button type="button" aria-label={visible[index - 1] ? `Guia anterior: ${visible[index - 1].title}` : undefined} disabled={index <= 0} onClick={() => select(visible[index - 1].file)}><ArrowLeft size={17} aria-hidden="true" /> <span>{visible[index - 1]?.title ?? 'Anterior'}</span></button>
            <button type="button" aria-label={visible[index + 1] ? `Próximo guia: ${visible[index + 1].title}` : undefined} disabled={index >= visible.length - 1} onClick={() => select(visible[index + 1].file)}><span>{visible[index + 1]?.title ?? 'Próximo'}</span> <ArrowRight size={17} aria-hidden="true" /></button>
          </footer>
        </> : <p role="status">Tente outro termo de busca.</p>}
      </article>
    </div>
  </div>;
}
