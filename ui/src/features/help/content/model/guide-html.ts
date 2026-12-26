import { Marked } from 'marked';
import { GUIDES_URL } from '../constants/guide-html.constants.ts';
import { guides } from '../constants/guides.constants';
import { headingSlug } from './heading-slug';
import type { Place } from '../../center/types/help.types';

const imageFiles = import.meta.glob('../../../../../../docs/guias/img/*.{png,jpg,jpeg,webp,svg}', { query: '?url', import: 'default', eager: true }) as Record<string, string>;
const guideNames = new Set(guides.map(guide => guide.file));
const escapeHtml = (value: string) => value.replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]!);

function guideFromHref(currentFile: string, href: string): Place | null {
  try {
    const resolved = new URL(href, `${GUIDES_URL}grupo/${currentFile}`);
    const file = resolved.pathname.split('/').pop()!;
    return resolved.origin === 'https://help.invalid' && resolved.pathname.startsWith('/docs/guias/') && guideNames.has(file) ? { file, anchor: resolved.hash.slice(1) } : null;
  } catch { return null; }
}

const guideLink = ({ file, anchor }: Place, label: string) => `<a href="#ajuda/${encodeURIComponent(file)}" data-help-guide="${escapeHtml(file)}" data-help-anchor="${escapeHtml(anchor)}">${label}</a>`;

/** A guide as the page shows it: raw HTML is escaped, links to other guides open here and the topics are listed at the top. */
export function markdownToHtml(source: string, currentFile: string): string {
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
      const path = new URL(href, `${GUIDES_URL}grupo/${currentFile}`).pathname;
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
