// @ts-check
import { assignRefs, resolveRef } from '../../../domain/screen/tree/nodes/refs.mjs';
import { flatten } from '../../../domain/screen/tree/nodes/nodes.mjs';
import { namedNodes, whereabouts } from '../../../domain/screen/tree/sources/named-nodes.mjs';
import { centreOf, distance } from '../../../domain/screen/facts/screen-geometry.mjs';
import { FIRST_LOOK_MS, OFFERED, OPENING_LOOKS, OPENING_MS, STILL_LOOKS } from '../../session/control/device-control.constants.mjs';

const labelled = (/** @type {any[]} */ nodes) => nodes.map(node => ({ id: node.ref, name: `${node.role} "${node.name ?? node.value ?? ''}"` }));
/** What can be acted on now, offered when what was asked is not there. */
export const actionable = (/** @type {any[]} */ nodes) => labelled(nodes.filter(node => node.actions?.length).slice(0, OFFERED));

/** Finds on the screen the element a ref or a text points to. @param {{ table: any, glance: () => Promise<any>, whole: () => Promise<any>, now: () => number, sleep: (ms: number) => Promise<void> }} deps */
export function createElementFinder({ table, glance, whole, now, sleep }) {
  /**
   * The element a ref points to. A ref that is gone is found again on the current screen by what it was (key, else role and name, narrowed by test id, then by the nearest place):
   * one clear match is used and told (an action with an effect needs it to be the only one of that kind), otherwise the actionable elements there are now are offered. `view` carries the one reading the call makes.
   */
  async function locate(/** @type {string} */ ref, /** @type {{ seen?: any }} */ view, /** @type {boolean} */ acting = false) {
    const live = resolveRef(table, ref);
    if (live) return live;
    const old = table.past.get(ref);
    view.seen ??= await glance();
    const nodes = flatten(assignRefs(table, view.seen.nodes, { count: false })).filter(node => node.ref);
    const byKey = old?.key === undefined ? [] : nodes.filter(node => node.key === old.key);
    const candidates = byKey.length ? byKey : old ? nodes.filter(node => node.role === old.role && node.name === old.name) : [];
    const sameId = candidates.filter(node => node.id === old?.id);
    const pool = old?.id !== undefined && sameId.length ? sameId : candidates;
    const was = old ? centreOf(old.rect) : { x: 0, y: 0 };
    const away = (/** @type {any} */ node) => distance(node.rect, was);
    const [first, second] = [...pool].sort((a, b) => away(a) - away(b));
    if (first && (!second || (!acting && away(first) <= away(second) / 2))) return { ...resolveRef(table, first.ref), reencontrado: `${old.name ? `"${old.name}"` : old.role}` };
    return { ask: pool.length ? 'AMBIGUOUS' : 'NOT_FOUND', options: pool.length ? labelled(pool) : actionable(nodes) };
  }

  /** The one element the text names (`namedNodes`), with refs given as an observation would; otherwise what to ask, with the options. */
  function byName(/** @type {any} */ seen, /** @type {string} */ text, /** @type {{ near?: string, inside?: string }} */ where) {
    const nodes = assignRefs(table, seen.nodes, { count: false });
    const chosen = namedNodes(nodes, text, where);
    if (chosen.length === 1) return resolveRef(table, chosen[0].ref);
    if (!chosen.length) return { ask: 'NOT_FOUND', options: actionable(flatten(nodes).filter(node => node.ref)) };
    return { ask: 'AMBIGUOUS', options: chosen.map(node => ({ id: node.ref, name: `${node.role} "${node.name ?? node.value}" (${whereabouts(node, nodes)})` })) };
  }

  /** The one element of the page with that name that is out of view; nothing when there is none or the name does not say which. */
  async function furtherDown(/** @type {string} */ text, /** @type {{ near?: string, inside?: string }} */ where) {
    const found = byName(await whole(), text, where);
    return 'ask' in found || found.source !== 'web' ? undefined : found;
  }

  /**
   * The named element; right after an action the next screen may still be opening, so one that is not there yet is looked for a little longer before being told missing.
   * On a page that stands still, one further down is found too: the touch brings it into view. `view.seen` stays what is in view.
   */
  async function namedSoon(/** @type {{ seen?: any }} */ view, /** @type {string} */ text, /** @type {{ near?: string, inside?: string }} */ where, /** @type {{ by: string, actedAt: number }} */ { by, actedAt }) {
    let found = byName(view.seen, text, where);
    const missing = () => by !== 'person' && 'ask' in found && found.ask === 'NOT_FOUND';
    let still = 0;
    for (let looks = 0; missing() && looks < OPENING_LOOKS && now() - actedAt < OPENING_MS; looks++) {
      const { signature } = view.seen;
      await sleep(FIRST_LOOK_MS);
      view.seen = await glance();
      still = view.seen.signature === signature && !view.seen.loading ? still + 1 : 0;
      found = byName(view.seen, text, where);
      if (still === STILL_LOOKS && missing()) { const below = await furtherDown(text, where); if (below) return below; still = -OPENING_LOOKS; }
    }
    return missing() && still >= 0 ? await furtherDown(text, where) ?? found : found;
  }

  return { locate, namedSoon };
}
