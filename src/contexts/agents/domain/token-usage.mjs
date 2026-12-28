// @ts-check
import { groupBy } from '../../../shared/domain/values/list/group-by.mjs';
import { REPLY } from './token-usage.constants.mjs';

/**
 * One request Claude answered, as Claude Code recorded it. `reads` are the tool answers it was the first to receive.
 * @typedef {{ key: string, agent: string, skill?: string, calls: string[], runner: boolean, reads: string[], sent: number, cached: number, written: number, measured: boolean }} ClaudeRequest
 * @typedef {{ requests: number, sent: number, cached: number, written: number }} Spent
 */

/** @param {Omit<Spent, 'requests'>[]} items @returns {Spent} */
const sum = items => ({ requests: items.length, sent: items.reduce((total, item) => total + item.sent, 0), cached: items.reduce((total, item) => total + item.cached, 0), written: items.reduce((total, item) => total + item.written, 0) });

/** @template {Omit<Spent, 'requests'>} T @param {T[]} items @param {(item: T) => string} nameOf */
const grouped = (items, nameOf) => [...groupBy(items, nameOf)].map(([name, group]) => ({ name, ...sum(group) })).sort((a, b) => b.sent + b.written - a.sent - a.written || a.name.localeCompare(b.name));

/**
 * The requests a session caused: the ones that called the Runner for it and the ones that only read what it answered. Each counts once and whole, never split by guess.
 * @param {ClaudeRequest[]} requests @param {Map<string, string>} calls what each call of the session did, by its id
 */
export function requestsOfSession(requests, calls) {
  return requests.flatMap(request => {
    const did = [...new Set(request.calls.flatMap(id => calls.get(id) ?? []))];
    if (!did.length && (request.runner || !request.reads.some(id => calls.has(id)))) return [];
    const { key, agent, skill, sent, cached, written, measured } = request;
    return [{ key, agent, skill, action: did.join(' + ') || REPLY, sent, cached, written, measured }];
  });
}

/** What the screen and the agent read. A request without a measure is told apart and never enters a total. @param {ReturnType<typeof requestsOfSession>} requests @param {number} unknown calls of the session Claude keeps no record of */
export function usageView(requests, unknown) {
  const measured = requests.filter(request => request.measured);
  const skilled = measured.filter(request => request.skill);
  return { ...sum(measured), unmeasured: requests.length - measured.length, unknown,
    actions: grouped(measured, request => request.action), agents: grouped(measured, request => request.agent), skills: grouped(skilled, request => /** @type {string} */ (request.skill)) };
}
