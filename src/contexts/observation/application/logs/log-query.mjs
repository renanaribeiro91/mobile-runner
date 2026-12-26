// @ts-check
import { eventId } from '../../infrastructure/logs/reading/log-event.mjs';
import { SEVERITY_ORDER } from '../../domain/logs/severity/severities.constants.mjs';

const isTime = (/** @type {string} */ mark) => !Number.isNaN(Date.parse(mark));

/** `since` and `until` are either an ISO time or the id of an event already seen. */
const after = (/** @type {string} */ since) => isTime(since) ? (/** @type {any} */ event) => Date.parse(event.ts) > Date.parse(since) : (/** @type {any} */ event) => eventId(event) > since;
const upTo = (/** @type {string} */ until) => isTime(until) ? (/** @type {any} */ event) => Date.parse(event.ts) <= Date.parse(until) : (/** @type {any} */ event) => eventId(event) <= until;

/** The request fields a filter reads: the event's own detail, written where the request was observed. */
export const requestOf = (/** @type {any} */ event) => event.channel === 'http' && !event.code ? event.detail ?? {} : null;

/**
 * Predicate for the request filters, or null when none was asked. Filters apply to the app's requests only: with one set,
 * every other kind of event is left out.
 * @param {{ method?: string, host?: string, statusMin?: number, statusMax?: number, failed?: boolean }} filters
 */
export function requestFilter({ method, host, statusMin, statusMax, failed }) {
  if (method === undefined && !host && statusMin === undefined && statusMax === undefined && failed === undefined) return null;
  const hostNeedle = host?.toLowerCase();
  return (/** @type {any} */ event) => {
    const request = requestOf(event);
    if (!request) return false;
    if (method !== undefined && request.method !== method) return false;
    if (hostNeedle && !String(request.host ?? '').toLowerCase().includes(hostNeedle)) return false;
    if (statusMin !== undefined && !(request.status >= statusMin)) return false;
    if (statusMax !== undefined && !(request.status <= statusMax)) return false;
    return failed === undefined || Boolean(request.failed) === failed;
  };
}

/**
 * The events a query asks for, oldest first. The text search runs on what the person sees (code and message).
 * @param {any[]} events @param {any} query
 */
export function filterLogs(events, { channel, channels, minSeverity, search, since, until, ...request }) {
  const wanted = channels ?? (channel ? [channel] : undefined);
  const floor = minSeverity ? SEVERITY_ORDER.indexOf(minSeverity) : 0;
  const needle = typeof search === 'string' ? search.trim().toLowerCase() : '';
  const requests = requestFilter(request);
  const later = since ? after(since) : null, earlier = until ? upTo(until) : null;
  return events.filter(event => (!wanted || wanted.includes(event.channel)) && SEVERITY_ORDER.indexOf(event.severity) >= floor && (!later || later(event)) && (!earlier || earlier(event))
    && (!requests || requests(event)) && (!needle || `${event.code ?? ''} ${event.message}`.toLowerCase().includes(needle)));
}

/** Whether the query narrows the stored events, so a limit has to apply to what matches and not to what is stored. */
export const isFiltered = (/** @type {any} */ query) => Boolean(query.search?.trim() || query.since || query.until || query.minSeverity || query.channels?.length > 1 || requestFilter(query));

export const failedRequest = (/** @type {any} */ event) => { const request = requestOf(event); return Boolean(request && (request.failed || request.status >= 400)); };

/**
 * Counts and the few events that decide the next step, over everything the filters leave (the whole window, not a sample).
 * The Runner keeps the latest events of a session (10 000 in the index), so `from` says where the window really starts.
 * `navigations` is how often the app loaded a page (a reload included) in that window; `lastId` is the mark to read forward from.
 * @param {any[]} events
 */
export function summarizeLogs(events) {
  /** @type {Record<string, Record<string, number>>} */
  const counts = { channel: {}, severity: {} };
  for (const event of events) for (const key of ['channel', 'severity']) counts[key][event[key]] = (counts[key][event[key]] ?? 0) + 1;
  const navigations = events.filter(event => event.code === 'APP_NAVIGATED');
  return { total: events.length, from: events[0]?.ts ?? null, to: events.at(-1)?.ts ?? null, byChannel: counts.channel, bySeverity: counts.severity,
    phase: [...events].reverse().find(event => event.channel === 'runner' && /^PHASE_/.test(event.code ?? '')) ?? null,
    consoleErrors: events.filter(event => event.channel === 'console' && ['error', 'fatal'].includes(event.severity)).slice(-5),
    failedRequests: events.filter(failedRequest).slice(-10),
    navigations: { count: navigations.length, last: navigations.at(-1) ?? null },
    lastId: events.at(-1)?.id ?? null };
}
