import { useEffect, useRef } from 'react';
import { terminalStates } from '../../../shared/state/model/status';
import type { SessionList } from '../../page/hooks/use-session-list';
import { useArtifactReveal } from './use-artifact-reveal';
import { useSessionRemoval } from './use-session-removal';
import { useSessionRerun } from './use-session-rerun';
import { useSessionStop } from '../../stop/hooks/use-session-stop';

/** What the person does to a session, which one is being worked on and what went wrong with each. */
export function useSessionActions({ sessions, selectedId, isInstall, pick, refresh, active }: Pick<SessionList, 'sessions' | 'selectedId' | 'isInstall' | 'pick' | 'refresh'> & { active: boolean }) {
  const stopping = useSessionStop({ sessions, refresh });
  const rerunning = useSessionRerun({ pick, refresh });
  const artifact = useArtifactReveal();
  const clearNotes = () => { stopping.clearStopFailure(); artifact.clearArtifactFailure(); rerunning.clearRerunNote(); removal.clearRemoval(); };
  const removal = useSessionRemoval({ isInstall, refresh, clearNotes });
  const clearAll = useRef(clearNotes);
  clearAll.current = clearNotes;
  // Leaving the screen ends what it was telling.
  useEffect(() => { if (!active) clearAll.current(); }, [active]);
  const stateOf = (id: string) => sessions.find(session => session.id === id)?.state;
  const keptNow = removal.kept.filter(item => stateOf(item.id) !== undefined);
  const { stopFailure } = stopping, { artifactFailure } = artifact, { rerunNote } = rerunning;
  return {
    remove: removal.remove, removing: removal.removing, verify: removal.verify, verifying: removal.verifying,
    relink: stopping.relink, stop: stopping.stop, stopChosen: stopping.stopChosen, rerun: rerunning.rerun, revealArtifact: artifact.revealArtifact,
    isStopping: stopping.isStopping, isRerunning: rerunning.isRerunning, isRevealing: artifact.isRevealing, isRelinking: stopping.isRelinking,
    notes: {
      stop: stopFailure && stateOf(stopFailure.id) === stopFailure.state ? stopFailure.text : '',
      artifact: artifactFailure && selectedId === artifactFailure.id ? artifactFailure.text : '',
      rerun: rerunNote && selectedId === rerunNote.id && (rerunNote.existing || terminalStates.has(stateOf(rerunNote.id) ?? '')) ? rerunNote.text : '',
      remove: removal.removeFailure, live: keptNow.filter(item => item.reason === 'LIVE'), uncertain: keptNow.filter(item => item.reason === 'UNCERTAIN'),
    },
  };
}
export type SessionActions = ReturnType<typeof useSessionActions>;
