import { useState } from 'react';
import { invoke } from '../../../../../shared/runner/model/runner';
import { explain } from '../../../../../shared/runner/model/runner-error';
import type { SessionList } from '../../page/hooks/use-session-list';

/** "Iniciar novamente": the same choices again, and what was said about it. */
export function useSessionRerun({ pick, refresh }: Pick<SessionList, 'pick' | 'refresh'>) {
  const [rerunningId, setRerunningId] = useState('');
  const [rerunNote, setRerunNote] = useState<{ id: string; text: string; existing?: boolean } | null>(null);
  async function rerun(sessionId: string) {
    if (rerunningId) return;
    setRerunningId(sessionId); setRerunNote({ id: sessionId, text: 'Verificando as mesmas escolhas…' });
    try {
      const result = await invoke('session.rerun', { sessionId }) as { started: { id: string; existing?: boolean } | null; blockers?: string[] };
      // An identical session was already running: the answer is that one, and the screen says it opened it.
      if (result.started?.existing) { pick(result.started.id); setRerunNote({ id: result.started.id, existing: true, text: 'Já havia uma sessão igual em andamento: abri ela em vez de começar outra.' }); await refresh(); }
      else if (result.started) { setRerunNote(null); await refresh(); }
      else setRerunNote({ id: sessionId, text: (result.blockers ?? []).join(' ') || 'A verificação não terminou. Abra Nova sessão com as mesmas escolhas para ver o que falta.' });
    } catch (error) {
      setRerunNote({ id: sessionId, text: explain(error) });
    }
    finally { setRerunningId(''); }
  }
  return { rerun, rerunNote, clearRerunNote: () => setRerunNote(null), isRerunning: (id: string) => rerunningId === id };
}
