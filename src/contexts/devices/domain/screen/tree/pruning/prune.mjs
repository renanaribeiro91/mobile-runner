// @ts-check
// The limits that keep a screen tree small. Pure: no IO, no clock.
import { LIMITS } from '../nodes/tree.constants.mjs';
import { flatten } from '../nodes/nodes.mjs';

/** @param {string} text @param {number} max */
const clip = (text, max) => text.length > max ? `${text.slice(0, max - 1)}…` : text;

/**
 * One adapter node, cleaned: strings clipped, values of secure fields dropped, rect rounded.
 * @param {any} raw
 */
function cleanNode({ key, id, cls, ...raw }) {
  const rect = raw.rect ?? { x: 0, y: 0, w: 0, h: 0 };
  const secure = raw.state?.secure === true;
  return { ...raw, rect: { x: Math.round(rect.x), y: Math.round(rect.y), w: Math.round(rect.w), h: Math.round(rect.h) },
    name: typeof raw.name === 'string' && raw.name ? clip(raw.name, LIMITS.name) : undefined,
    value: !secure && raw.value != null && raw.value !== '' ? clip(String(raw.value), LIMITS.value) : undefined,
    children: (raw.children ?? []).map(cleanNode) };
}

const bare = (/** @type {any} */ node) => !node.name && node.value === undefined && !node.actions?.length && !node.opaque && !node.note;

/** The words of a button, listed again as a text inside it. */
const echoes = (/** @type {any} */ child, /** @type {any} */ parent) => child.role === 'text' && child.name === parent.name && child.value === undefined && !child.actions?.length && !child.children.length;

/** Passage nodes lift their children; a wrapper around a single identical child disappears, and so does the text that only repeats the name of what holds it. */
function collapse(/** @type {any[]} */ nodes) {
  return nodes.flatMap(node => {
    const children = collapse(node.children ?? []);
    if (bare(node)) return children;
    if (children.length === 1 && !node.actions?.length && children[0].name === node.name && node.value === undefined) return children;
    return [{ ...node, children: children.filter(child => !echoes(child, node)) }];
  });
}

/** More than `LIMITS.similar` siblings of one role keep the first ones and say how many went away. */
function limitSimilar(/** @type {any[]} */ nodes, /** @type {{ omitted: number }} */ tally) {
  const counts = new Map();
  let dropped = 0;
  const kept = nodes.filter(node => {
    const count = (counts.get(node.role) ?? 0) + 1; counts.set(node.role, count);
    if (count <= LIMITS.similar) return true;
    dropped += 1 + flatten(node.children ?? []).length;
    return false;
  }).map(node => ({ ...node, children: limitSimilar(node.children ?? [], tally) }));
  tally.omitted += dropped;
  return dropped ? [...kept, { note: `… +${dropped} itens parecidos (use scroll ou root)`, rect: { x: 0, y: 0, w: 0, h: 0 }, children: [] }] : kept;
}

/** Of each role, the first `few` of the siblings. */
function firstFew(/** @type {any[]} */ nodes, /** @type {number} */ few) {
  const counts = new Map();
  return nodes.filter(node => { const count = (counts.get(node.role) ?? 0) + 1; counts.set(node.role, count); return count <= few; });
}

/**
 * Keeps `max` nodes level by level, so a cut never leaves a child without its parent. A long row of look-alikes (the days of a calendar) gives only its first ones at first,
 * so that the buttons after it ("Cancelar", "Ok") are not what the cut takes; what is left of the budget goes back to the row.
 */
function capNodes(/** @type {any[]} */ roots, /** @type {number} */ max, /** @type {{ omitted: number }} */ tally) {
  let budget = max;
  const keep = new Set();
  for (const few of [LIMITS.few, Infinity]) for (let level = firstFew(roots, few); level.length && budget > 0;) {
    const next = [];
    for (const node of level) {
      if (!keep.has(node)) { if (budget <= 0) break; keep.add(node); budget--; }
      next.push(...firstFew(node.children ?? [], few));
    }
    level = next;
  }
  const rebuild = (/** @type {any[]} */ nodes) => nodes.filter(node => keep.has(node)).map(node => ({ ...node, children: rebuild(node.children ?? []) }));
  const kept = rebuild(roots);
  tally.omitted += flatten(roots).length - flatten(kept).length;
  return kept;
}

/**
 * Observation tree to what the agent reads: clipped, collapsed, limited. `omitted` counts every node left out.
 * @param {any[]} raw @param {{ maxNodes?: number, similar?: boolean }} [options] `similar: false` keeps every sibling that looks alike, up to `maxNodes`.
 */
export function pruneTree(raw, { maxNodes = LIMITS.maxNodes, similar = true } = {}) {
  const tally = { omitted: 0 };
  const whole = collapse(raw.map(cleanNode));
  const limited = similar ? limitSimilar(whole, tally) : whole;
  return { nodes: capNodes(limited, Math.min(Math.max(maxNodes, 1), LIMITS.maxNodesCeiling), tally), omitted: tally.omitted };
}
