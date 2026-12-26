import { useEffect, useState } from 'react';
import { invoke } from '../../../../../shared/runner/model/runner';
import { usePollHealth } from '../../../shared/polling/hooks/use-poll-health';
import { watchLogs } from '../../../logs/reading/model/watch-logs';

/** The steps a session that is getting ready has gone through, read from its own logs. */
export function useSessionPhases(sessionId: string, waiting: boolean) {
  const [codes, setCodes] = useState<string[]>([]);
  const [linkedNotes, setLinkedNotes] = useState<string[]>([]);
  const [phaseNote, setPhaseNote] = useState('');
  const { showNotice, failed, succeeded } = usePollHealth();
  useEffect(() => {
    if (!waiting) return;
    let live = true;
    let querying = false;
    let again = false;
    let seen: { id?: string; code?: string; message?: string }[] = [];
    const load = async (): Promise<boolean> => {
      if (querying) { again = true; return true; }
      querying = true;
      let answered = false;
      try {
        const since = seen.at(-1)?.id;
        const result = await invoke('logs.query', { sessionId: sessionId, channel: 'runner', limit: 200, ...(since ? { since } : {}) });
        if (!live) return true;
        if (!Array.isArray(result)) throw new Error('Invalid logs');
        if (!since || result.length) {
          seen = since ? [...seen, ...result].slice(-200) : result;
          setCodes(seen.flatMap(item => typeof item.code === 'string' ? [item.code] : []));
          setLinkedNotes(seen.filter(item => item.code === 'PHASE_LINKED_PROVIDER' && typeof item.message === 'string').map(item => item.message as string));
          setPhaseNote(seen.filter(item => item.code?.startsWith('PHASE_') && item.code !== 'PHASE_LINKED_PROVIDER' && typeof item.message === 'string').at(-1)?.message ?? '');
        }
        succeeded();
        answered = true;
      } catch { if (live) failed(); }
      finally { querying = false; if (again && live) { again = false; void load(); } }
      return answered;
    };
    succeeded();
    const stopWatching = watchLogs(sessionId, load);
    return () => { live = false; stopWatching(); };
  }, [sessionId, waiting, failed, succeeded]);
  return { codes, linkedNotes, phaseNote, showNotice };
}
