import { useState } from 'react';
import { ConfirmDialog } from '../../../../../shared/choice/components/ConfirmDialog';
import { namesText, stopEffect } from '../../../shared/state/model/session-text';
import { StopAlso } from './StopAlso';
import { stopLabel } from '../model/stop-label';
import type { Props, StopAsked } from '../types/stop-dialog.types';
import { NONE } from '../model/stop-selection';
import { withItem } from '../../../../../shared/choice/model/marked-items';

/** One confirmation for both directions: the apps that use the session and the projects it uses, each stopped only when chosen. */
export function StopDialog({ request, session, links, users, onCancel, onConfirm }: Props) {
  const alive = links.filter(link => link.alive);
  const [choice, setChoice] = useState<StopAsked>({ request: null, providers: NONE, hosts: NONE });
  // The choice starts over at each request to stop, not at each new reading of the list: the linked projects only this session started come checked.
  if (choice.request !== request) setChoice({ request, hosts: NONE, providers: new Set(alive.filter(link => link.startedHere && !link.others.length).map(link => link.sessionId)) });
  const { providers, hosts } = choice;
  const chosen = alive.filter(link => providers.has(link.sessionId));
  const label = request?.label ?? '';
  const many = users.length > 1;
  return <ConfirmDialog open={!!request} title={`Parar ${label}?`} confirmLabel={stopLabel(label, 1 + providers.size + hosts.size)} onCancel={onCancel}
    onConfirm={() => onConfirm({ hosts: [...hosts], exclusive: chosen.filter(link => !link.others.length).map(link => link.sessionId), shared: chosen.filter(link => link.others.length).map(link => link.sessionId) })}>
    <p>{label}: {stopEffect(session)}</p>
    {users.length > 0 && <>
      <p>Usado por {users.length} {many ? 'apps' : 'app'}. {many ? 'Eles seguem rodando' : 'Ele segue rodando'} com o endereço publicado.</p>
      <StopAlso legend="Parar também" testId="stop-hosts" items={users} checked={hosts} onToggle={(id, on) => setChoice(current => ({ ...current, hosts: withItem(current.hosts, id, on) }))} /></>}
    {request?.recording && <p className="hint">A gravação em andamento termina e é salva.</p>}
    {request?.shared && <p className="hint">O compartilhamento na rede local é encerrado.</p>}
    <StopAlso legend="Parar também" testId="stop-providers" checked={providers} onToggle={(id, on) => setChoice(current => ({ ...current, providers: withItem(current.providers, id, on) }))}
      items={alive.map(link => ({ id: link.sessionId, text: link.label, ...(link.others.length ? { note: `Também usado por ${link.others.join(', ')}` } : {}) }))} />
    {chosen.filter(link => link.others.length).map(link => <p key={link.sessionId} className="hint">{namesText(link.others)} {link.others.length > 1 ? 'passam' : 'passa'} a usar o endereço publicado de {link.label}.</p>)}
  </ConfirmDialog>;
}
