import { useEffect, useState } from 'react';
import { ask, invoke } from '../../../../shared/runner/model/runner';
import { explain } from '../../../../shared/runner/model/runner-error';
import { noTeams, teamsFrom } from '../model/team';
import type { SigningNote } from '../types/signing-team.types';

/** The Apple teams this Mac signs for and which one the Runner uses. */
export function useSigningTeam() {
  const [found, setFound] = useState(noTeams);
  const [saving, setSaving] = useState(false);
  const [note, setNote] = useState<SigningNote>({ text: '', failed: false });
  useEffect(() => {
    let active = true;
    ask<object>('settings.get', { signingTeams: true }).then(settings => { if (active) setFound(teamsFrom(settings)); }, () => { if (active) setFound({ ...noTeams, unreadable: true }); });
    return () => { active = false; };
  }, []);
  async function save(team: string) {
    if (saving) return;
    setSaving(true);
    try {
      await invoke('settings.set', { iosSigningTeam: team || null });
      setFound(current => ({ ...current, chosen: team, vanished: '' }));
      setNote({ text: 'Equipe salva. Vale para as próximas sessões em iPhone.', failed: false });
    } catch (error) { setNote({ text: explain(error), failed: true }); }
    finally { setSaving(false); }
  }
  return { ...found, saving, note, save };
}
