import { invoke } from '../../../../shared/runner/model/runner';
import { PenLine } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Disclosure } from '../../../../shared/text/components/disclosure';
import { explain } from '../../../../shared/runner/model/runner-error';
import type { Team } from '../types/signing-team.types';

const labelOf = (team: Team) => team.name ? `${team.name} (${team.id})` : team.id;
const isTeam = (item: unknown): item is Team => !!item && typeof (item as Team).id === 'string' && ((item as Team).name === undefined || typeof (item as Team).name === 'string');

/** Which Apple team signs the agent that drives a real iPhone; offered only when this Mac has more than one. */
export function SigningTeam() {
  const [teams, setTeams] = useState<Team[]>([]);
  const [chosen, setChosen] = useState('');
  const [vanished, setVanished] = useState('');
  const [unreadable, setUnreadable] = useState(false);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<{ text: string; failed: boolean }>({ text: '', failed: false });

  useEffect(() => {
    let active = true;
    void invoke('settings.get', { signingTeams: true }).then(value => {
      const found = value as { signingTeams?: unknown; iosSigningTeam?: string | null };
      if (!active || !Array.isArray(found.signingTeams)) return;
      const list = found.signingTeams.filter(isTeam);
      const preferred = found.iosSigningTeam ?? '';
      setTeams(list);
      setChosen(list.some(team => team.id === preferred) ? preferred : '');
      setVanished(preferred && list.length && !list.some(team => team.id === preferred) ? preferred : '');
    }).catch(() => { if (active) setUnreadable(true); });
    return () => { active = false; };
  }, []);

  async function save(team: string) {
    if (saving) return;
    setSaving(true);
    try {
      await invoke('settings.set', { iosSigningTeam: team || null });
      setChosen(team); setVanished(''); setNote({ text: 'Equipe salva. Vale para as próximas sessões em iPhone.', failed: false });
    } catch (error) { setNote({ text: explain(error), failed: true }); }
    finally { setSaving(false); }
  }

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
