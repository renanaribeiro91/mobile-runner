export type LinkView = { sessionId: string; repositoryId: string; label: string; alive: boolean; state: string; source?: 'local' | 'published'; fallbackReason?: 'stopped' | 'stopped-by-you' | 'failed' };
type Source = 'local' | 'published';
const sources: [Source, string][] = [['local', 'Seu código'], ['published', 'Endereço publicado']];

/** One line per linked project: its name (opens its session) and where the app gets it from. The selector always shows what the core is using, never the last click. */
export function LinkedProjects({ links, open, choose, busy }: { links: LinkView[]; open: (sessionId: string) => void; choose: (repositoryId: string, source: Source) => void; busy: (repositoryId: string) => boolean }) {
  const onCode = links.filter(link => (link.source ?? 'local') === 'local').length;
  return <div className="session-links" data-testid="session-links">
    <span className="session-links-title" id="linked-projects-title">Projetos ligados · {onCode} de {links.length} no seu código</span>
    <ul className="link-list" data-scroll={links.length > 3 || undefined} aria-labelledby="linked-projects-title">{links.map(link => {
      const working = busy(link.repositoryId);
      return <li key={link.repositoryId} className="link-source" data-testid="link-source">
        <button type="button" className="link" onClick={() => open(link.sessionId)}>{link.label}</button>
        <select aria-label={`De onde vem ${link.label}`} value={link.source ?? 'local'} disabled={working} onChange={event => choose(link.repositoryId, event.target.value as Source)}>
          {sources.map(([value, text]) => <option key={value} value={value}>{text}</option>)}
        </select>
        {working && <span className="hint" role="status">Reiniciando o servidor do app…</span>}
        {!working && link.source === 'published' && link.fallbackReason === 'stopped-by-you' && <span className="hint" data-testid="link-stopped-by-you">Parado por você</span>}
      </li>;
    })}</ul>
  </div>;
}
