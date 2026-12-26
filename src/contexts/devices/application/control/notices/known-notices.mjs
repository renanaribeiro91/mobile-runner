// @ts-check
import { plainText } from '../../../../../shared/text/plain/plain-text.mjs';
import { assignRefs, resolveRef } from '../../../domain/screen/tree/nodes/refs.mjs';
import { closerOf } from '../../../domain/known-screens/known-notices.mjs';
import { FIRST_LOOK_MS } from '../../session/control/device-control.constants.mjs';

/**
 * Closes, for the agent, the notices the person turned on for this app when one is over the screen. With none turned on it costs nothing. Each is closed at most once in a request, told in the activity and in the answer; one that could not be closed is left as it is.
 * @param {{ notices?: () => Promise<import('../../../domain/known-screens/known-screen.d.mts').KnownNotice[]>, table: any, sources: any, reader: any, log?: (event: any) => Promise<any>, now: () => number, sleep: (ms: number) => Promise<void> }} deps
 */
export function createKnownNotices({ notices, table, sources, reader, log, now, sleep }) {
  /** For one request: `clear(seen, wanted)` answers the screen without the notices; what the request itself asks for (`wanted`) is never closed under it. */
  return function clearing() {
    /** @type {string[]} */
    const closed = [], tried = new Set();
    async function clear(/** @type {any} */ seen, /** @type {(string | undefined)[]} */ wanted = []) {
      if (!notices || !seen?.nodes) return seen;
      const asked = wanted.filter(text => text !== undefined).map(plainText);
      for (const notice of await notices()) {
        if (tried.has(notice.id) || asked.some(text => text === plainText(notice.tap) || plainText(notice.see).includes(text) || text.includes(plainText(notice.see)))) continue;
        const button = closerOf(assignRefs(table, seen.nodes, { count: false }), notice);
        if (!button) continue;
        tried.add(notice.id);
        const started = now();
        let ok = true;
        try { const entry = resolveRef(table, button.ref); await sources.route('tap', entry).tap(entry, {}); } catch { ok = false; }
        reader.changedAt = now();
        await log?.({ channel: 'activity', severity: ok ? 'info' : 'warn', message: ok ? `Fechou o aviso conhecido "${notice.see}"` : `Não conseguiu fechar o aviso conhecido "${notice.see}"`, ts: new Date(now()).toISOString(), detail: { verb: 'notice', ok, ms: Math.max(0, Math.round(now() - started)) } }).catch(() => {});
        if (!ok) continue;
        closed.push(notice.see);
        await sleep(FIRST_LOOK_MS);
        seen = await reader.glance();
      }
      return seen;
    }
    return { clear, told: () => closed.length ? { avisos: [...closed] } : {} };
  };
}
