import { hostIsMac } from '../../../../shared/platforms/model/platform-labels';
import { forHost } from './host-text';
import type { Guide } from '../../center/types/help.types';

// Keep the Markdown in docs/guias as the single source of help content.
const markdownFiles = import.meta.glob('../../../../../../docs/guias/*/*.md', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;
export const guideContent = Object.fromEntries(Object.entries(markdownFiles).map(([path, content]) => [path.split('/').pop()!, forHost(content, hostIsMac)])) as Record<string, string>;

const searchable = (value: string) => value.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLocaleLowerCase('pt-BR');
/** Whether the guide has what the person searched for, in the title or in the text. */
export const guideMatches = (guide: Guide, search: string) => { const query = searchable(search.trim()); return !query || searchable(`${guide.title} ${guideContent[guide.file] ?? ''}`).includes(query); };
