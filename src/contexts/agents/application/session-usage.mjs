// @ts-check
import { groupBy } from '../../../shared/domain/values/list/group-by.mjs';
import { requestsOfSession, usageView } from '../domain/token-usage.mjs';

/**
 * What the agents spent on a session. Every amount comes from Claude's own record of the request; the calls the Runner answered say which requests are of this session.
 * @param {{ rootOf: (sessionId: string) => Promise<string>, requestsOf: (wanted: { configDir: string, conversation: string, calls: string[], since: number }) => Promise<import('../domain/token-usage.mjs').ClaudeRequest[]>,
 *   files: { addCall: Function, readCalls: (root: string) => Promise<any[]>, readKept: (root: string) => Promise<any[]>, keep: Function }, homeDir: string, onCall?: (sessionId: string) => void }} deps
 */
export function createSessionUsage({ rootOf, requestsOf, files, homeDir, onCall = () => {} }) {
  /** @type {Map<string, Promise<ReturnType<typeof usageView>>>} */
  const reading = new Map();

  /** @param {string} sessionId */
  async function read(sessionId) {
    const root = await rootOf(sessionId);
    const calls = await files.readCalls(root);
    if (!calls.length) return usageView([], 0);
    const traced = calls.filter(item => item.call && item.conversation);
    const actions = new Map(traced.map(item => [item.call, item.action]));
    const talks = groupBy(traced, item => `${item.configDir ?? ''}\n${item.conversation}`);
    const requests = (await Promise.all([...talks.values()].map(items => requestsOf({ configDir: items[0].configDir || homeDir, conversation: items[0].conversation, calls: items.map(item => item.call), since: items[0].at })))).flat();
    const kept = await files.readKept(root);
    /** @type {Map<string, any>} */
    const all = new Map(kept.map(item => [item.key, item]));
    const found = requestsOfSession(requests, actions);
    for (const item of found) all.set(item.key, item);
    const shown = [...all.values()];
    if (JSON.stringify(shown) !== JSON.stringify(kept)) await files.keep(root, shown);
    const known = new Set(requests.flatMap(request => request.calls));
    // With the record gone, what was kept is the answer: nothing is said to be missing.
    const missing = found.length || !kept.length ? traced.filter(item => !known.has(item.call)).length : 0;
    return usageView(shown, calls.length - traced.length + missing);
  }

  return {
    /** @param {{ sessionId: string, action: string, call?: string, conversation?: string, configDir?: string }} payload */
    async record({ sessionId, ...call }) { await files.addCall(await rootOf(sessionId), { at: Date.now(), ...call }); onCall(sessionId); },
    /** @param {string} sessionId */
    usage(sessionId) {
      const running = reading.get(sessionId) ?? read(sessionId).finally(() => reading.delete(sessionId));
      reading.set(sessionId, running);
      return running;
    },
  };
}
