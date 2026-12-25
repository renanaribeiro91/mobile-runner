import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { LogEvent } from '../model/log-model';
import { READ_LIMIT, countNew, isWhole, keepNewest, readLogs, readNewest, sameLog, trimmed } from '../model/log-reading';
import { usePollHealth } from '../../shared/hooks/use-poll-health';
import { watchLogs } from '../model/watch-logs';

type Options = { sessionId: string; active: boolean; visible: boolean; ended: boolean; entries?: LogEvent[]; /** Whether the person is reading above the newest line. */ reading: RefObject<() => boolean> };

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
        const since = previous?.at(-1)?.id;
        // The first read of a session is two: the newest lines first (the list is on screen in a few tens of milliseconds), then the whole window.
        let first: LogEvent[] | null = null;
        if (!previous) {
          first = await readNewest(sessionId);
          if (!active) return true;
          latest.current = first; setRows(first); setLoading(false);
        }
        const received = first && isWhole(first) ? [] : await readLogs(since ? { sessionId, limit: READ_LIMIT, since } : { sessionId, limit: READ_LIMIT });
        if (!active) return true;
        // Events are time-ordered by id, so what came after the last one seen is appended and the view keeps its newest `limit`.
        const logs = first ? (isWhole(first) ? first : received) : since ? keepNewest([...previous!, ...received], reading.current()) : received;
        const changed = first ? logs !== first : since ? received.length > 0 : !previous || previous.length !== logs.length || previous.some((log, index) => !sameLog(log, logs[index]));
        if (changed) {
          const added = first ? 0 : since ? received.length : countNew(previous, logs);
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
