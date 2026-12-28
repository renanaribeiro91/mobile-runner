// @ts-check
import { RunnerError } from '../../../../../shared/domain/errors/errors.mjs';
import { activityText } from '../../../domain/screen/activity/activity-text.mjs';
import { assignRefs } from '../../../domain/screen/tree/nodes/refs.mjs';
import { flatten } from '../../../domain/screen/tree/nodes/nodes.mjs';
import { safeUrl } from '../../../domain/screen/activity/safe-url.mjs';
import { atPoint, screenDiff, screenHead } from '../../../domain/screen/facts/screen-facts.mjs';
import { CHANGING, EARLY_LOOK_MS, EXPECT_MS, TEXT_OPS, TOUCHES } from '../../session/control/device-control.constants.mjs';
import { actionable } from '../screen/element-finder.mjs';
import { readingsAgree } from '../screen/screen-reader.mjs';
import { scrollUntil } from './scroll-until.mjs';

/** What the action expected and what was on the screen instead. */
const expectation = (/** @type {any} */ met) => ({ esperado: met.ok, ...(met.ok ? {} : { ...(met.titulo ? { titulo: met.titulo } : {}), ...(met.dialogo ? { dialogo: met.dialogo } : {}), ...(met.parecido ? { parecido: met.parecido } : {}), tela: met.resumo }) });

/**
 * One gesture from start to end: finds the element, makes sure it can be reached, acts, looks at the screen again and says what changed.
 * @param {{ clearing: ReturnType<typeof import('../notices/known-notices.mjs').createKnownNotices>, sources: ReturnType<typeof import('../screen/session-sources.mjs').createSessionSources>, reader: ReturnType<typeof import('../screen/screen-reader.mjs').createScreenReader>,
 *   finder: ReturnType<typeof import('../screen/element-finder.mjs').createElementFinder>, reachable: ReturnType<typeof import('./reachable-target.mjs').createReachableTarget>,
 *   look: ReturnType<typeof import('../../session/flow/screen-wait.mjs').createScreenWait>, table: any, native?: any, web?: any, log?: (event: any) => Promise<any>, now: () => number, sleep: (ms: number) => Promise<void> }} deps
 */
export function createGesture({ clearing, sources, reader, finder, reachable, look, table, native, web, log, now, sleep }) {
  let actedAt = -Infinity;
  const glance = () => reader.glance().catch(() => undefined);
  const refused = (/** @type {any} */ question) => ({ ok: false, ...question, obs: table.obs });

  async function record(/** @type {string} */ op, /** @type {any} */ args, /** @type {any} */ entry, /** @type {{ ok: boolean, started: number, by: string, failure?: any }} */ { ok, started, by, failure }) {
    if (!log || !CHANGING.has(op) || by === 'person') return;
    const target = entry ? { ref: entry.ref, ...(entry.role ? { role: entry.role } : {}), ...(entry.name ? { label: entry.name } : {}), rect: entry.rect } : undefined;
    const page = op === 'navigate' && typeof args.url === 'string' ? safeUrl(args.url) : null;
    const screen = reader.screen ? { w: reader.screen.w, h: reader.screen.h } : undefined;
    const reason = typeof failure?.details?.reason === 'string' ? { reason: failure.details.reason } : {};
    await log({ channel: 'activity', severity: ok ? 'info' : 'warn', message: activityText(op, entry, wordsOf(args, entry)), ts: new Date(now()).toISOString(),
      detail: { verb: op, ...(target ? { target } : {}), ...(!entry && args.at ? { at: { x: args.at.x, y: args.at.y } } : {}), ...(screen ? { screen } : {}), ...(page ? { url: page.url } : {}), ok,
        ...(failure?.code ? { code: failure.code, ...reason } : {}), ms: Math.max(0, Math.round(now() - started)) } }).catch(() => {});
  }

  /** The screen right after the action. One that has not moved yet may still be about to: "nothing changed" is only told after a second look. */
  async function afterwards(/** @type {any} */ before, /** @type {boolean} */ expects) {
    const began = now(), after = await glance();
    if (!after || expects || now() - began >= EARLY_LOOK_MS || !readingsAgree(before, after) || after.signature !== before.signature) return after;
    await sleep(EARLY_LOOK_MS);
    return glance();
  }

  async function act(/** @type {string} */ op, /** @type {any} */ entry, /** @type {any} */ args, /** @type {{ view: { seen?: any }, toEntry: any, by: string, started: number, expect?: string, timeoutMs?: number, clear?: any }} */ { view, toEntry, by, started, expect, timeoutMs, clear }) {
    const adapter = sources.route(op, entry);
    // A touch made inside the page does not go through the screen: the page scrolls an element into view itself, and nothing over the app gets in its way. On the iPhone the page's touches are made on the screen.
    const onScreen = TOUCHES.has(op) && (adapter !== web || web.onScreen === true);
    const reach = entry && onScreen && !entry.state?.focused;
    // Typing always changes the field, so text ops skip the before/after readings that only say whether the screen changed.
    const watch = args.check !== false && !TEXT_OPS.has(op);
    const before = view.seen ?? (watch || reach ? reader.already() ?? await glance() : undefined);
    const target = reach ? await reachable(adapter, entry, before ?? await glance()) : entry;
    if (by !== 'person' && onScreen) await native?.clearOfBanner?.(target, args);
    const under = !entry && args.at && TOUCHES.has(op) && before ? atPoint(before.nodes, args.at) : undefined;
    reader.changedAt = now();
    const scrolls = op === 'scroll' && args.until;
    const outcome = scrolls ? await scrollUntil(reader.glance, adapter, entry, args) : await adapter[op](target, { ...args, toEntry });
    reader.changedAt = now();
    const after = watch && before ? await afterwards(before, Boolean(expect)) : undefined;
    actedAt = now();
    await record(op, args, entry, { ok: true, started, by });
    const met = expect ? await look({ text: expect }, { timeoutMs, usualMs: EXPECT_MS, seen: after, clear }) : undefined;
    const verified = readingsAgree(before, after), changed = verified && after.signature !== before.signature;
    return { ok: true, resumo: activityText(op, entry, wordsOf(args, entry)), ...(under ? { noPonto: `${under.role} "${under.name}"` } : {}),
      ...(verified ? { mudou: changed, ...(changed ? { ...screenDiff(before.nodes, after.nodes), ...screenHead(after.nodes) } : {}) } : watch || outcome?.confirmado === false ? { confirmado: false } : {}),
      ...(met ? expectation(met) : {}), obs: table.obs, ...(scrolls ? outcome : {}) };
  }

  /** `by` is who asks: what the agent does is told in the session's activity, what the person does on the screen is not. */
  return async function gesture(/** @type {string} */ op, /** @type {any} */ { expect, timeoutMs, ...args }, /** @type {string} */ by) {
    // An element named by its text is found on the reading the action makes anyway: no separate observation first.
    const named = args.target !== undefined && args.ref === undefined && args.at === undefined;
    const view = { seen: named ? await reader.glance() : undefined };
    const { clear, told } = by === 'person' ? { clear: undefined, told: () => ({}) } : clearing();
    const lookFor = () => finder.namedSoon(view, args.target, args, { by, actedAt });
    if (named && clear) view.seen = await clear(view.seen, [args.target]);
    let entry = named ? await lookFor() : args.ref !== undefined ? await finder.locate(args.ref, view, true) : undefined;
    // A notice may have opened while the element was looked for.
    if (named && clear && entry && 'ask' in entry) { const free = await clear(view.seen, [args.target]); if (free !== view.seen) { view.seen = free; entry = await lookFor(); } }
    if (entry && 'ask' in entry) return { ...refused(entry), ...told() };
    if (op === 'type' && entry?.state?.secure && entry.state.system) throw new RunnerError('FORBIDDEN_TARGET');
    const toEntry = typeof args.to === 'string' ? await finder.locate(args.to, view, true) : undefined;
    if (toEntry && 'ask' in toEntry) return refused(toEntry);
    const started = now();
    // An element the page no longer has under that ref is found again once, then the action goes to where it is now.
    for (let retried = false; ; retried = true) try {
      return { ...await act(op, entry, args, { view, toEntry, by, started, expect, timeoutMs, clear }), ...told() };
    } catch (error) {
      if (/** @type {any} */ (error)?.code !== 'STALE_REF') { await record(op, args, entry, { ok: false, started, by, failure: error }); throw error; }
      if (!entry || retried) return refused({ ask: 'NOT_FOUND', options: actionable(flatten(assignRefs(table, (await glance())?.nodes ?? [], { count: false }))) });
      table.past.set(entry.ref, entry);
      table.entries.delete(entry.ref);
      view.seen = undefined;
      entry = await finder.locate(entry.ref, view, true);
      if ('ask' in entry) return refused(entry);
    }
  };
}

const wordsOf = (/** @type {any} */ args, /** @type {any} */ entry) => ({ direction: args.direction, key: args.key, url: args.url, at: !entry });
