import { useCallback, useEffect, useRef, useState } from 'react';
import type { LogEvent } from '../types/log-model.types';
import { readFurther, readNewest, trimmed } from '../model/log-reading';
import { usePollHealth } from '../../../shared/polling/hooks/use-poll-health';
import { watchLogs } from '../model/watch-logs';
import type { Options } from '../types/use-log-rows.types';

/** The lines of a session, read as they are written. Lines that arrive while the person reads are counted, never lost. */
export function useLogRows({ sessionId, active: sessionActive, visible, ended, entries, reading }: Options) {
  const [rows, setRows] = useState<LogEvent[]>([]);
  const [newCount, setNewCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [complete, setComplete] = useState(Boolean(entries));
  const { stalled, failed, succeeded, showNotice } = usePollHealth();
  const latest = useRef<LogEvent[] | null>(null);
  const loadedFor = useRef('');
  useEffect(() => { if (entries) { latest.current = entries; setRows(entries); setLoading(false); } }, [entries]);
  useEffect(() => {
    if (!sessionActive || entries || !visible) return;
    let active = true;
    let querying = false;
    // A notice that arrives while a read runs is not lost: one more read follows.
    let again = false;
    async function load(): Promise<boolean> {
      if (querying) { again = true; return true; }
      querying = true;
      let answered = false;
      try {
        const previous = latest.current;
        // The first read of a session is two: the newest lines first (the list is on screen in a few tens of milliseconds), then the whole window.
        let first: LogEvent[] | null = null;
        if (!previous) {
          first = await readNewest(sessionId);
          if (!active) return true;
          latest.current = first; setRows(first); setLoading(false);
        }
        const { logs, changed, added } = await readFurther(sessionId, previous, first, reading.current);
        if (!active) return true;
        if (changed) {
          latest.current = logs;
          // The list always takes what arrived, as DevTools does: reading only stops it from scrolling by itself, and the new lines are counted.
          setRows(logs);
          if (added && reading.current()) setNewCount(count => count + added);
        }
        // One task later than the rows, so the list goes to the newest of them before the pointer can hold it.
        setTimeout(() => { if (active) setComplete(true); });
        succeeded();
        answered = true;
      } catch {
        if (active) failed(!latest.current);
      } finally {
        querying = false;
        if (active) setLoading(false);
        if (again && active) { again = false; void load(); }
      }
      return answered;
    }
    // Coming back to the tab keeps what was read: only another session starts over.
    if (loadedFor.current !== sessionId) { latest.current = null; loadedFor.current = sessionId; setComplete(false); }
    succeeded();
    if (ended) void load();
    const stopWatching = ended ? undefined : watchLogs(sessionId, load);
    return () => { active = false; stopWatching?.(); };
  }, [sessionId, sessionActive, visible, entries, ended, reading, failed, succeeded]);
  const clearNew = useCallback(() => setNewCount(0), []);
  /** The person is on the newest line again: the oldest may leave. */
  const showLatest = useCallback(() => {
    setNewCount(0);
    if (latest.current) { latest.current = trimmed(latest.current); setRows(latest.current); }
  }, []);
  return { rows, newCount, loading, complete, stalled, showNotice, clearNew, showLatest };
}
