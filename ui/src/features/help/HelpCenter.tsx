import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type MouseEvent } from 'react';
import { ArrowLeft, ArrowRight, Check, Copy, ExternalLink, Search } from 'lucide-react';
import { Marked } from 'marked';
import { messageFor } from '../../runner-error';
import { hostIsMac } from '../platform-labels';
import { headingSlug } from './heading-slug';
import { forHost } from './host-text';
import './help.css';

type Page = 'doctor' | 'repos' | 'new' | 'sessions' | 'mirror' | 'agents';
type Guide = { file: string; title: string; page: Page; macOnly?: true };
type Group = { title: string; guides: Guide[] };

const allGroups: Group[] = [
  { title: 'Começar', guides: [
    { file: 'primeiros-passos.md', title: 'Primeiros passos', page: 'new' },
    { file: 'instalar-e-atualizar.md', title: 'Instalar e atualizar', page: 'doctor' },
    { file: 'pre-requisitos.md', title: 'Ferramentas deste computador', page: 'doctor' },
  ] },
  { title: 'Projetos', guides: [
    { file: 'cadastrar-projeto.md', title: 'Cadastrar projeto', page: 'repos' },
    { file: 'o-que-o-runner-faz.md', title: 'O que o Runner faz', page: 'repos' },
    { file: 'como-o-runner-funciona.md', title: 'Como o Runner funciona', page: 'repos' },
    { file: 'arquivo-do-projeto.md', title: 'Configurar o projeto', page: 'repos' },
    { file: 'propriedades-do-arquivo.md', title: 'Propriedades do arquivo', page: 'repos' },
    { file: 'ambientes.md', title: 'Escolher ambiente', page: 'repos' },
    { file: 'projetos-ligados.md', title: 'Projetos ligados', page: 'new' },
    { file: 'exemplos-de-projetos.md', title: 'Exemplos de projetos', page: 'repos' },
  ] },
  { title: 'Rodar', guides: [
    { file: 'navegador.md', title: 'Executar no navegador', page: 'new' },
    { file: 'android.md', title: 'Executar no Android', page: 'new' },
    { file: 'iphone-e-simulator.md', title: 'Executar no iPhone e simulador', page: 'new', macOnly: true },
    { file: 'live-reload.md', title: 'Live Reload e Branch', page: 'new' },
    { file: 'instalar-no-aparelho.md', title: 'Instalar o app no aparelho', page: 'new' },
    { file: 'rede-e-vpn.md', title: 'Rede e VPN', page: 'new' },
  ] },
  { title: 'Acompanhar', guides: [
    { file: 'sessoes-e-aparelhos.md', title: 'Gerenciar sessões', page: 'sessions' },
    { file: 'ver-aparelho-no-runner.md', title: 'Acompanhar o aparelho ao vivo', page: 'sessions' },
    { file: 'espelhamento.md', title: 'Espelhar celulares', page: 'mirror' },
  ] },
  { title: 'Claude', guides: [
    { file: 'claude.md', title: 'Usar com o Claude', page: 'agents' },
    { file: 'claude-ferramentas.md', title: 'O que pedir ao Claude', page: 'agents' },
    { file: 'claude-receitas.md', title: 'Receitas com o Claude', page: 'agents' },
    { file: 'telas-conhecidas.md', title: 'Telas conhecidas', page: 'repos' },
    { file: 'copiloto.md', title: 'Habilidades do Copiloto', page: 'agents' },
  ] },
  { title: 'Problemas comuns', guides: [{ file: 'problemas.md', title: 'Resolver problemas', page: 'doctor' }] },
];

const groups = allGroups.map(group => ({ ...group, guides: group.guides.filter(guide => hostIsMac || !guide.macOnly) }));

// Keep the Markdown in docs/guias as the single source of help content.
const markdownFiles = import.meta.glob('../../../../docs/guias/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
const imageFiles = import.meta.glob('../../../../docs/guias/img/*.{png,jpg,jpeg,webp,svg}', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const guideContent = Object.fromEntries(Object.entries(markdownFiles).map(([path, content]) => [path.split('/').pop()!, forHost(content, hostIsMac)])) as Record<string, string>;
const guides = groups.flatMap(group => group.guides);
const pageLabels: Record<Page, string> = { doctor: 'Ajustes', repos: 'Projetos', new: 'Nova sessão', sessions: 'Sessões', mirror: 'Espelhamento', agents: 'Agentes' };
const guideNames = new Set(guides.map(guide => guide.file));

const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);
const searchable = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');

type Place = { file: string; anchor: string };

function guideFromHref(currentFile: string, href: string): Place | null {
  try {
    const resolved = new URL(href, `https://help.invalid/docs/guias/${currentFile}`);
    const file = resolved.pathname.replace('/docs/guias/', '');
    return resolved.origin === 'https://help.invalid' && resolved.pathname.startsWith('/docs/guias/') && guideNames.has(file) ? { file, anchor: resolved.hash.slice(1) } : null;
  } catch { return null; }
}

const guideLink = ({ file, anchor }: Place, label: string) => `<a href="#ajuda/${encodeURIComponent(file)}" data-help-guide="${escapeHtml(file)}" data-help-anchor="${escapeHtml(anchor)}">${label}</a>`;

function markdownToHtml(source: string, currentFile: string): string {
  const topics: { title: string; anchor: string; depth: number }[] = [];
  const renderer = {
    html: ({ text }: { text: string }) => escapeHtml(text),
    heading(this: { parser: { parseInline(tokens: unknown[]): string } }, { tokens, depth, text }: { tokens: unknown[]; depth: number; text: string }) {
      const level = Math.min(6, depth + 1);
      const title = this.parser.parseInline(tokens);
      const slug = headingSlug(text), repeated = topics.filter(topic => topic.anchor === slug).length;
      const anchor = repeated ? `${slug}-${topics.length}` : slug;
      topics.push({ title, anchor, depth });
      return `<h${level} id="ajuda-${anchor}" tabindex="-1">${title}</h${level}>`;
    },
    link(this: { parser: { parseInline(tokens: unknown[]): string } }, { href, tokens }: { href: string; tokens: unknown[] }) {
      const label = this.parser.parseInline(tokens);
      const place = guideFromHref(currentFile, href);
      if (place) return guideLink(place, label);
      if (/^https?:\/\//i.test(href)) return `<a href="${escapeHtml(href)}" target="_blank" rel="noreferrer noopener">${label}<span class="help-external-mark" aria-hidden="true"> ↗</span></a>`;
      return `<span>${label}</span>`;
    },
    image({ href, text }: { href: string; text: string }) {
      const path = new URL(href, `https://help.invalid/docs/guias/${currentFile}`).pathname;
      const file = path.startsWith('/docs/guias/img/') ? path.split('/').pop() : undefined;
      const match = Object.entries(imageFiles).find(([key]) => file && key.endsWith(`/img/${file}`));
      return match ? `<img src="${escapeHtml(match[1])}" alt="${escapeHtml(text)}" loading="lazy" />` : `<span role="note">Imagem indisponível: ${escapeHtml(text)}</span>`;
    },
    code({ text, lang }: { text: string; lang?: string }) {
      const language = lang?.match(/^[a-z0-9+-]+$/i)?.[0] ?? '';
      return `<div class="help-code"><div class="help-code-toolbar"><span>${escapeHtml(language || 'Exemplo')}</span><button type="button" data-help-copy="${escapeHtml(encodeURIComponent(text))}">Copiar</button></div><pre><code>${escapeHtml(text)}</code></pre></div>`;
    },
  };
  const html = new Marked({ async: false, renderer }).parse(source) as string;
  const listed = topics.filter(topic => topic.depth === 2 || topic.depth === 3);
  if (!listed.some(topic => topic.depth === 3)) return html;
  const index = listed.map(({ title, anchor, depth }) => `<li${depth === 3 ? ' class="help-subtopic"' : ''}>${guideLink({ file: currentFile, anchor }, title)}</li>`).join('');
  return html.replace('</h2>', `</h2><details class="help-topics"><summary>Neste guia</summary><ul>${index}</ul></details>`);
}

export function HelpCenter({ onNavigate, open }: { onNavigate(page: string): void; open?: { file: string; request: number } }) {
  const [selectedFile, setSelectedFile] = useState(guides[0].file);
  useEffect(() => { if (open && guideNames.has(open.file)) setSelectedFile(open.file); }, [open]);
  const [search, setSearch] = useState('');
  const [copied, setCopied] = useState('');
  const [place, setPlace] = useState<Place | null>(null);
  const article = useRef<HTMLElement>(null);
  const query = searchable(search.trim());
  const matches = (guide: Guide) => !query || searchable(`${guide.title} ${guideContent[guide.file] ?? ''}`).includes(query);
  const visible = guides.filter(matches);
  const active = visible.find(guide => guide.file === selectedFile) ?? visible[0];
  const index = active ? visible.findIndex(guide => guide.file === active.file) : -1;

  const html = useMemo(() => active ? markdownToHtml(guideContent[active.file] ?? '# Guia indisponível', active.file) : '', [active]);

  // A guide opens at its start, and a link to a topic opens at the topic; `place` is a new object on every click, so the same link works twice.
  useEffect(() => {
    if (!place) return;
    const heading = place.anchor ? article.current?.querySelector<HTMLElement>(`[id="ajuda-${CSS.escape(place.anchor)}"]`) : null;
    article.current?.parentElement?.querySelector('[data-help-item][aria-current]')?.scrollIntoView({ block: 'nearest' });
    (heading ?? article.current)?.scrollIntoView({ block: 'start' });
    heading?.focus({ preventScroll: true });
  }, [place]);

  function select(file: string, anchor = '') {
    setSelectedFile(file);
    setPlace({ file, anchor });
    setSearch('');
    setCopied('');
  }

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
          const items = group.guides.filter(matches);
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
