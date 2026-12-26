import { invoke } from '../../../../../shared/runner/model/runner';
import { SEVERITY_ORDER } from '../../../../../../../src/contexts/observation/domain/logs/severity/severities.constants.mjs';
import { channels } from './log-model';
import type { LogEvent } from '../types/log-model.types';
import { QUICK_READ, READING_LIMIT, FOLLOW_LIMIT, TRIM_BLOCK, READ_LIMIT } from '../constants/log-reading.constants.ts';

export const trimmed = (logs: LogEvent[]) => logs.length > FOLLOW_LIMIT + TRIM_BLOCK ? logs.slice(-FOLLOW_LIMIT) : logs;
export const keepNewest = (logs: LogEvent[], reading: boolean) => reading ? logs.slice(-READING_LIMIT) : trimmed(logs);

function isLog(value: unknown, sessionId: string): value is LogEvent {
  if (!value || typeof value !== 'object') return false;
  const item = value as LogEvent;
  return item.sessionId === sessionId && typeof item.ts === 'string' &&
    channels.includes(item.channel) && SEVERITY_ORDER.includes(item.severity) &&
    typeof item.message === 'string' && (item.id === undefined || typeof item.id === 'string') && (item.code === undefined || typeof item.code === 'string');
}

export async function readLogs(query: object): Promise<LogEvent[]> {
  const result = await invoke('logs.query', query);
  if (!Array.isArray(result) || !result.every((item: unknown) => isLog(item, (query as { sessionId: string }).sessionId))) throw new Error('Invalid logs');
  return result as LogEvent[];
}

export function sameLog(a: LogEvent, b: LogEvent) {
  return a.ts === b.ts && a.message === b.message && a.channel === b.channel &&
    a.severity === b.severity && a.code === b.code && a.sessionId === b.sessionId;
}

/** How many lines of `next` came after the ones already seen. */
export function countNew(previous: LogEvent[] | null, next: LogEvent[]) {
  if (!previous?.length) return previous ? next.length : 0;
  const prefix = new Array<number>(next.length).fill(0);
  for (let i = 1, matched = 0; i < next.length; i++) {
    while (matched && !sameLog(next[i], next[matched])) matched = prefix[matched - 1];
    if (sameLog(next[i], next[matched])) matched++;
    prefix[i] = matched;
  }
  let matched = 0;
  for (const log of previous) {
    while (matched && (matched === next.length || !sameLog(log, next[matched]))) matched = prefix[matched - 1];
    if (matched < next.length && sameLog(log, next[matched])) matched++;
  }
  return next.length - matched;
}

/** The newest lines first, so the list is on screen in a few tens of milliseconds, then the whole window. */
export const readNewest = (sessionId: string) => readLogs({ sessionId, limit: QUICK_READ });
export const isWhole = (first: LogEvent[]) => first.length < QUICK_READ;

/** The whole session, oldest first, a page at a time: the saved file never stops at the lines on screen. */
export async function readWholeSession(sessionId: string): Promise<LogEvent[]> {
  const all: LogEvent[] = [];
  for (let since = '1970-01-01T00:00:00.000Z'; ;) {
    const page = await readLogs({ sessionId, limit: READ_LIMIT, since });
    all.push(...page);
    const last = page.at(-1)?.id;
    if (page.length < READ_LIMIT || !last) return all;
    since = last;
  }
}

/**
 * What the screen keeps after one more read. Events are time-ordered by id, so what came after the last one seen is appended and the view keeps its newest window.
 * `first` is the quick read of a session's newest lines, when this is its first. `added` counts the lines that arrived since what was on screen.
 */
export async function readFurther(sessionId: string, previous: LogEvent[] | null, first: LogEvent[] | null, reading: () => boolean) {
  const since = previous?.at(-1)?.id;
  const received = first && isWhole(first) ? [] : await readLogs(since ? { sessionId, limit: READ_LIMIT, since } : { sessionId, limit: READ_LIMIT });
  const logs = first ? (isWhole(first) ? first : received) : since ? keepNewest([...previous!, ...received], reading()) : received;
  const changed = first ? logs !== first : since ? received.length > 0 : !previous || previous.length !== logs.length || previous.some((log, index) => !sameLog(log, logs[index]));
  const added = !changed || first ? 0 : since ? received.length : countNew(previous, logs);
  return { logs, changed, added };
}
