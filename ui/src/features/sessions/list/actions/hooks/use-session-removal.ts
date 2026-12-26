import { useState } from 'react';
import { ask, invoke } from '../../../../../shared/runner/model/runner';
import { explain } from '../../../../../shared/runner/model/runner-error';
import { removeInstalls } from '../../../../installs/model/installs';
import type { SessionList } from '../../page/hooks/use-session-list';
import type { Kept } from '../types/use-session-actions.types';

/** Cleaning the history: what goes, what had to stay and the check that lets it go. `clearNotes` drops every warning on screen before a new cleaning. */
export function useSessionRemoval({ isInstall, refresh, clearNotes }: Pick<SessionList, 'isInstall' | 'refresh'> & { clearNotes: () => void }) {
  const [removing, setRemoving] = useState(false);
  const [kept, setKept] = useState<Kept[]>([]);
  const [removeFailure, setRemoveFailure] = useState('');
  const [verifying, setVerifying] = useState(false);
  /** @returns whether the list was cleaned; what could not go is told by `kept`. */
  async function remove(ids: string[]) {
    setRemoving(true);
    clearNotes();
    const installIdsChosen = ids.filter(id => isInstall(id)), sessionIds = ids.filter(id => !isInstall(id));
    try {
      if (installIdsChosen.length) await removeInstalls(installIdsChosen);
      const result = sessionIds.length ? await ask<{ kept: Kept[] }>('session.remove', { sessionIds }) : { kept: [] };
      setKept(result.kept);
      await refresh();
      return true;
    } catch (error) {
      setRemoveFailure(explain(error));
      return false;
    } finally {
      setRemoving(false);
    }
  }
  async function verify(ids: string[]) {
    setVerifying(true);
    try { await Promise.all(ids.map(sessionId => invoke('session.verify', { sessionId }))); }
    catch (error) { setRemoveFailure(explain(error)); }
    finally { setKept([]); setVerifying(false); }
    await refresh();
  }
  return { remove, removing, verify, verifying, kept, removeFailure, clearRemoval: () => { setKept([]); setRemoveFailure(''); } };
}
