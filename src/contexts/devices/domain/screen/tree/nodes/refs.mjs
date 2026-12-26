// @ts-check
// The stable refs the agent acts on. Pure: no IO, no clock.
import { centreOf, distance } from '../../facts/screen-geometry.mjs';
import { LIMITS } from './tree.constants.mjs';

/** @param {any} node @param {string} parent @param {number} index */
function fingerprintOf(node, parent, index) {
  if (node.key !== undefined) return `${node.source}|key:${node.key}`;
  return `${parent}/${node.source}|${node.id ?? ''}|${node.cls ?? node.role}|${node.name ?? ''}#${index}`;
}

/** Refs only grow: a ref that died is never handed out again, and its identity is kept (`past`) so the element can be found again. */
export function createRefTable() {
  return { next: 1, obs: 0, entries: /** @type {Map<string, any>} */ (new Map()), past: /** @type {Map<string, any>} */ (new Map()) };
}

/**
 * Gives every node of a new observation its ref: the one of the node it matches in the previous observation
 * (same fingerprint, the closest rectangle on a tie), or a fresh one. Refs that matched nothing die.
 * Only a reading the agent receives is counted (`count`); one the Runner makes to find an element by name keeps the refs true without moving `obs`.
 * @param {ReturnType<typeof createRefTable>} table @param {any[]} roots
 */
export function assignRefs(table, roots, { count = true } = {}) {
  const previous = new Map();
  for (const entry of table.entries.values()) previous.set(entry.fp, [...(previous.get(entry.fp) ?? []), entry]);
  const claimed = new Set();
  const entries = new Map();
  const visitAll = (/** @type {any[]} */ nodes, /** @type {string} */ parent) => {
    const seen = new Map();
    return nodes.map(node => {
      const base = fingerprintOf(node, parent, 0);
      const index = seen.get(base) ?? 0; seen.set(base, index + 1);
      return visit(node, parent, index);
    });
  };
  const visit = (/** @type {any} */ node, /** @type {string} */ parent, /** @type {number} */ index) => {
    const fp = fingerprintOf(node, parent, index);
    const free = (previous.get(fp) ?? []).filter((/** @type {any} */ entry) => !claimed.has(entry.ref));
    const here = centreOf(node.rect);
    const ref = free.sort((a, b) => distance(a.rect, here) - distance(b.rect, here))[0]?.ref ?? `e${table.next++}`;
    claimed.add(ref);
    entries.set(ref, { ref, fp, key: node.key, id: node.id, source: node.source, role: node.role, cls: node.cls, name: node.name, rect: node.rect, state: node.state, size: typeof node.value === 'string' ? node.value.length : 0 });
    return { ref, ...node, children: visitAll(node.children ?? [], fp) };
  };
  const tree = visitAll(roots, '');
  for (const [ref, entry] of table.entries) if (!entries.has(ref)) table.past.set(ref, entry);
  for (const ref of table.past.keys()) { if (table.past.size <= LIMITS.pastRefs) break; table.past.delete(ref); }
  table.entries = entries;
  if (count) table.obs++;
  return tree;
}

/** @param {ReturnType<typeof createRefTable>} table @param {string} ref */
export const resolveRef = (table, ref) => table.entries.get(ref);
