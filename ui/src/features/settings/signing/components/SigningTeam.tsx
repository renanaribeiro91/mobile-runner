import { PenLine } from 'lucide-react';
import { Disclosure } from '../../../../shared/text/components/Disclosure';
import { useSigningTeam } from '../hooks/use-signing-team';
import { labelOf } from '../model/team';

/** Which Apple team signs the agent that drives a real iPhone; offered only when this Mac has more than one. */
export function SigningTeam() {
  const { teams, chosen, vanished, unreadable, saving, note, save } = useSigningTeam();
  if (unreadable) return <p role="status" className="hint">Não foi possível ler as equipes de assinatura agora. Abra Ajustes de novo mais tarde.</p>;
  if (teams.length < 2 && !vanished) return null;
  return <Disclosure icon={PenLine} summaryId="signing-team-title" summary="Equipe de assinatura do iPhone">
    <div className="field"><label htmlFor="signing-team">Equipe</label>
      <select id="signing-team" value={chosen} disabled={saving} onChange={event => { void save(event.target.value); }}>
        <option value="">Automática (a primeira da lista)</option>
        {teams.map(team => <option key={team.id} value={team.id}>{labelOf(team)}</option>)}
      </select></div>
    <p className="hint">Este Mac assina para mais de uma equipe Apple. Escolha a que o Runner usa para controlar o iPhone.</p>
    {vanished && <p role="status" className="hint">A equipe escolhida ({vanished}) não está mais neste Mac. O Runner usa {labelOf(teams[0])}.</p>}
    {note.text && (note.failed ? <p role="alert">{note.text}</p> : <p aria-live="polite" className="hint">{note.text}</p>)}
  </Disclosure>;
}
