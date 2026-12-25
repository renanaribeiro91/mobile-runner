import { invoke } from '../../../../shared/runner/runner';
import { channels, severities, type LogEvent } from './log-model';

/** How many of the newest lines the first read asks for: what fits on screen, so the list appears before the whole window is read. */
const QUICK_READ = 100;
// While the person reads above the newest line nothing leaves the top under their eyes: the list keeps growing up to this, then trims when they follow again.
const READING_LIMIT = 10000;
// Following the newest line, the oldest leave in blocks, not one by one: the list changes shape rarely, out of sight at the top.
const FOLLOW_LIMIT = 5000;
const TRIM_BLOCK = 500;
/** The most one read brings; the list draws only what is in sight, so its cost does not grow with it. */
export const READ_LIMIT = 1000;
export const trimmed = (logs: LogEvent[]) => logs.length > FOLLOW_LIMIT + TRIM_BLOCK ? logs.slice(-FOLLOW_LIMIT) : logs;
export const keepNewest = (logs: LogEvent[], reading: boolean) => reading ? logs.slice(-READING_LIMIT) : trimmed(logs);

function isLog(value: unknown, sessionId: string): value is LogEvent {
  if (!value || typeof value !== 'object') return false;
  const item = value as LogEvent;
  return item.sessionId === sessionId && typeof item.ts === 'string' &&
    channels.includes(item.channel) && severities.includes(item.severity) &&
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
