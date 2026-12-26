import { SHOWN_CHANGES } from '../constants/update-banner.constants.ts';

/** Only the items of the notes: the version line and the section headings are layout, not changes. */
export function UpdateChanges({ notes = '' }: { notes?: string }) {
  const items = notes.split('\n').flatMap(line => /^\s*[-*+]\s+(.+)$/.exec(line)?.[1].trim() || []);
  const more = items.length - SHOWN_CHANGES;
  if (!items.length) return null;
  return <details><summary>O que mudou</summary><ul>{items.slice(0, SHOWN_CHANGES).map(line => <li key={line}>{line}</li>)}</ul>{more > 0 && <p className="hint">E mais {more} {more === 1 ? 'mudança' : 'mudanças'}.</p>}</details>;
}
