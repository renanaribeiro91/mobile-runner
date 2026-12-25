import { useEffect, useState } from 'react';
import { ConfirmDialog } from '../../../../shared/components/confirm';
import type { Session } from '../../shared/model/session.types';
import type { LinkedView } from '../../links/model/session-links';
import { namesText, stopEffect } from '../../shared/model/session-text';
import { StopAlso, stopLabel, type StopAlsoItem } from './StopAlso';

export type StopRequest = { id: string; label: string; recording: boolean; shared: boolean };
export type StopChoice = { hosts: string[]; exclusive: string[]; shared: string[] };
type Props = { request: StopRequest | null; session?: Session; links: LinkedView[]; users: StopAlsoItem[]; onCancel: () => void; onConfirm: (choice: StopChoice) => void };

const NONE: ReadonlySet<string> = new Set();
const withItem = (current: ReadonlySet<string>, id: string, on: boolean) => { const next = new Set(current); if (on) next.add(id); else next.delete(id); return next; };

/** One confirmation for both directions: the apps that use the session and the projects it uses, each stopped only when chosen. */
export function StopDialog({ request, session, links, users, onCancel, onConfirm }: Props) {
  const [providers, setProviders] = useState(NONE);
  const [hosts, setHosts] = useState(NONE);
  const alive = links.filter(link => link.alive);
  // The linked projects only this session started come checked.
  // biome-ignore lint/correctness/useExhaustiveDependencies: a escolha recomeça a cada pedido de parar, não a cada releitura da lista.
  useEffect(() => { setHosts(NONE); setProviders(new Set(alive.filter(link => link.startedHere && !link.others.length).map(link => link.sessionId))); }, [request]);
  const chosen = alive.filter(link => providers.has(link.sessionId));
  const label = request?.label ?? '';
  const many = users.length > 1;
  return <ConfirmDialog open={!!request} title={`Parar ${label}?`} confirmLabel={stopLabel(label, 1 + providers.size + hosts.size)} onCancel={onCancel}
    onConfirm={() => onConfirm({ hosts: [...hosts], exclusive: chosen.filter(link => !link.others.length).map(link => link.sessionId), shared: chosen.filter(link => link.others.length).map(link => link.sessionId) })}>
    <p>{label}: {stopEffect(session)}</p>
    {users.length > 0 && <>
      <p>Usado por {users.length} {many ? 'apps' : 'app'}. {many ? 'Eles seguem rodando' : 'Ele segue rodando'} com o endereço publicado.</p>
      <StopAlso legend="Parar também" testId="stop-hosts" items={users} checked={hosts} onToggle={(id, on) => setHosts(current => withItem(current, id, on))} /></>}
    {request?.recording && <p className="hint">A gravação em andamento termina e é salva.</p>}
    {request?.shared && <p className="hint">O compartilhamento na rede local é encerrado.</p>}
    <StopAlso legend="Parar também" testId="stop-providers" checked={providers} onToggle={(id, on) => setProviders(current => withItem(current, id, on))}
      items={alive.map(link => ({ id: link.sessionId, text: link.label, ...(link.others.length ? { note: `Também usado por ${link.others.join(', ')}` } : {}) }))} />
    {chosen.filter(link => link.others.length).map(link => <p key={link.sessionId} className="hint">{namesText(link.others)} {link.others.length > 1 ? 'passam' : 'passa'} a usar o endereço publicado de {link.label}.</p>)}
  </ConfirmDialog>;
}
