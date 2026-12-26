import type { ReactNode } from 'react';
import { ALL } from '../constants/space-bar.constants.ts';

/** The header of an open item of Sessões, the same for a session and an install: the picker among the running ones, its actions and what is true of it. */
export function SpaceBar({ choices, id, pick, showAll, actionsLabel, actions, identity, facts }: { choices: { id: string; text: string }[]; id: string; pick: (id: string) => void; showAll: () => void; actionsLabel: string; actions: ReactNode; identity: ReactNode; facts: ReactNode[] }) {
  return <header className="session-bar">
    <div className="session-pick">
      <label htmlFor="session-pick" className="sr-only">Sessão</label>
      <select id="session-pick" title={choices.find(choice => choice.id === id)?.text} value={id} onChange={event => { if (event.target.value === ALL) showAll(); else pick(event.target.value); }}>
        {choices.map(choice => <option key={choice.id} value={choice.id}>{choice.text}</option>)}
        <option value={ALL}>Todas as sessões</option>
      </select>
    </div>
    <div className="session-actions" role="toolbar" aria-label={actionsLabel}>{actions}</div>
    {identity}
    {facts.length > 0 && <ul className="session-facts" aria-label="Estado">{facts}</ul>}
  </header>;
}

/** The one tag every row and every open item carries: what it is, in the words of Nova sessão. */
export const KindTag = ({ kind, testId = true }: { kind: string; testId?: boolean }) => <span className="badge session-kind" data-testid={testId ? 'session-kind' : undefined}>{kind}</span>;
