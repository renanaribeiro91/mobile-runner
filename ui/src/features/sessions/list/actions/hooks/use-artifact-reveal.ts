import { useState } from 'react';
import { invoke } from '../../../../../shared/runner/model/runner';
import { explain } from '../../../../../shared/runner/model/runner-error';

/** Shows where a session's result is on this computer. */
export function useArtifactReveal() {
  const [artifactFailure, setArtifactFailure] = useState<{ id: string; text: string } | null>(null);
  const [revealingId, setRevealingId] = useState('');
  async function revealArtifact(sessionId: string) {
    if (revealingId) return;
    setArtifactFailure(null);
    setRevealingId(sessionId);
    try { await invoke('artifact.reveal', { sessionId }); }
    catch (error) { setArtifactFailure({ id: sessionId, text: explain(error) }); }
    finally { setRevealingId(''); }
  }
  return { revealArtifact, artifactFailure, clearArtifactFailure: () => setArtifactFailure(null), isRevealing: (id: string) => revealingId === id };
}
