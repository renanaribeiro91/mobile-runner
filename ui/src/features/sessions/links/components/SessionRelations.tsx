import { Fragment } from 'react';
import { RotateCcw, ScrollText } from 'lucide-react';
import { iconSize } from '../../../../shared/components/icons';
import { LinkedProjects, type LinkView } from './LinkedProjects';
import { SessionNotice } from '../../workspace/components/SessionNotice';
import type { LinkSource, Session } from '../../shared/model/session.types';

export type Relations = { links: LinkView[]; usedBy: { id: string; label: string }[]; openSession: (id: string) => void; switchLink: (repositoryId: string, source: LinkSource) => void; relink: (repositoryId: string) => void; isRelinking: (repositoryId: string) => boolean };

/** The other sessions this one depends on or serves, and what to do when one of them stops. */
export function SessionRelations({ session, running, stopping, onStop, links, usedBy, openSession, switchLink, relink, isRelinking }: Relations & { session: Session; running: boolean; stopping: boolean; onStop: () => void }) {
  return <>
      {usedBy.length > 0 && <p className="session-relations" data-testid="session-used-by">Usado por {usedBy.map((user, index) => <Fragment key={user.id}>{index > 0 && ', '}<button type="button" className="link" onClick={() => openSession(user.id)}>{user.label}</button></Fragment>)}</p>}
      {session.unused && <p className="session-relations" data-testid="session-unused">Sem app usando. <button type="button" className="link" disabled={stopping} onClick={onStop}>Parar</button></p>}
      {links.length > 0 && !running && <p className="session-relations" data-testid="session-links">Ligado a {links.map((link, index) => <Fragment key={link.sessionId}>{index > 0 && ', '}<button type="button" className="link" onClick={() => openSession(link.sessionId)}>{link.label}</button></Fragment>)}</p>}
      {links.length > 0 && running && <LinkedProjects links={links} open={openSession} choose={switchLink} busy={isRelinking} />}
      {running && links.filter(link => link.source === 'published' && (link.fallbackReason === 'failed' || link.fallbackReason === 'stopped')).map(link => <SessionNotice key={link.repositoryId} tone={link.fallbackReason === 'failed' ? 'warn' : 'info'} testId={link.fallbackReason === 'failed' ? 'link-failed' : 'link-fell-stopped'} title={link.fallbackReason === 'failed' ? `${link.label} não subiu` : `${link.label} foi parado`}
        action={<>{link.fallbackReason === 'failed' && link.sessionId && <button type="button" onClick={() => openSession(link.sessionId)}><ScrollText size={iconSize.md} aria-hidden="true" />Ver o erro</button>}
          <button type="button" disabled={isRelinking(link.repositoryId)} onClick={() => switchLink(link.repositoryId, 'local')}><RotateCcw size={iconSize.md} aria-hidden="true" />Voltar para o seu código</button></>}>
        {link.fallbackReason === 'failed' ? `O app está usando ${link.label} publicado. Corrija o erro e volte para o seu código.` : `O app está usando ${link.label} publicado, porque ele parou antes de ficar pronto.`}</SessionNotice>)}
      {running && links.filter(link => !link.alive && link.source !== 'published').map(link => <SessionNotice key={link.sessionId} alert tone="danger" testId="link-stopped" title={`${link.label} parou`}
        action={<><button type="button" disabled={isRelinking(link.repositoryId)} onClick={() => relink(link.repositoryId)}><RotateCcw size={iconSize.md} aria-hidden="true" />Iniciar de novo</button>
          <button type="button" disabled={isRelinking(link.repositoryId)} onClick={() => switchLink(link.repositoryId, 'published')}>Usar o endereço publicado</button></>}>O app ficou sem ele.</SessionNotice>)}
  </>;
}
