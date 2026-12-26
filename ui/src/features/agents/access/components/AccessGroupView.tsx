import { ExternalLink, ShieldCheck } from 'lucide-react';
import { BusyText } from '../../../../shared/feedback/components/busy';
import type { AccessGroup, GrantFailure } from '../types/access.types';

const accessBadge = { ok: { text: 'Liberado', tone: 'ok' }, missing: { text: 'Falta liberar', tone: 'warn' }, unknown: { text: 'Não conferido', tone: undefined } } as const;

/** The accesses of one place (this computer or a phone): what each is for, its state and how to allow it. */
export function AccessGroupView({ group, granting, grantFailure, onGrant }: { group: AccessGroup; granting: string; grantFailure: GrantFailure | null; onGrant(id: string): void }) {
  const [title, ...rest] = group.name.split(' · ');
  return <div className="access-group">
    <h3>{title}{rest.length > 0 && <em>{rest.join(' · ')}</em>}</h3>
    {group.items.map(entry => {
      const badge = accessBadge[entry.state];
      const working = granting === entry.id;
      return <div className="row agent-row access-item" key={entry.id}>
        <div className="row-main"><strong>{entry.title}</strong><span>{entry.purpose}</span>{entry.detail && <span>{entry.detail}</span>}</div>
        <span className="hint">{entry.where}</span>
        <div className="agent-badge"><span className="badge" data-tone={badge.tone}>{badge.text}</span></div>
        <div className="agent-action">{entry.state !== 'ok' && (entry.action
          ? <button type="button" disabled={working} aria-busy={working} onClick={() => { onGrant(entry.id); }}>{working ? <BusyText busy idle="" working="Liberando…" /> : <><ShieldCheck size={16} aria-hidden="true" />{entry.action}</>}</button>
          : entry.url ? <a href={entry.url} target="_blank" rel="noreferrer"><ExternalLink size={14} aria-hidden="true" />Ver como fazer</a> : undefined)}</div>
        {grantFailure?.id === entry.id && <p role="alert" className="access-wide">{grantFailure.message}</p>}
        {entry.state === 'missing' && entry.steps && <div className="access-how access-wide"><strong>Como liberar</strong><ol className="access-steps">{entry.steps.map(step => <li key={step}>{step}</li>)}</ol></div>}
      </div>;
    })}
  </div>;
}
