// @ts-check
// Which element a person means when they say its name. Pure: no IO, no clock.
import { plainText } from '../../../../shared/text/plain-text.mjs';
import { center, flatten } from './device-tree.mjs';

/**
 * The elements a name means, best meaning first: that exact name on something that can be acted on, inside something that can, or anywhere; else the ones that contain it, in the same order.
 * Only the first meaning that has any is returned, and an open dialog that has one answers alone. More than one means the name is not enough.
 * `inside` keeps only what is in the element with that name; `near` picks, of several, the one closest to it. Neither is found: nothing is chosen, never another one.
 * @param {any[]} nodes @param {string} text @param {{ near?: string, inside?: string }} [where] @returns {any[]}
 */
export function namedNodes(nodes, text, { near, inside } = {}) {
  const places = inside ? meant(nodes, inside, true) : [];
  if (inside && !places.length) return [];
  const chosen = meant(inside ? places.flatMap(place => place.children?.length ? place.children : []) : nodes, text);
  if (!near || chosen.length < 2) return chosen;
  const away = (/** @type {any} */ node) => Math.min(...meant(nodes, near, true).map(other => Math.hypot(center(other.rect).x - center(node.rect).x, center(other.rect).y - center(node.rect).y)));
  const [first, second] = chosen.map(node => ({ node, far: away(node) })).sort((a, b) => a.far - b.far);
  return Number.isFinite(first.far) && first.far < second.far ? [first.node] : chosen;
}

/** @param {any[]} nodes @param {string} text @param {boolean} [any] every element of the name, whether or not it can be acted on @returns {any[]} */
function meant(nodes, text, any = false) {
  const needle = plainText(text);
  /** @type {{ node: any, exact: boolean, acts: boolean, inside: boolean, dialog: boolean }[]} */
  const found = [];
  const walk = (/** @type {any[]} */ list, /** @type {boolean} */ inside, /** @type {boolean} */ dialog) => {
    for (const node of list) {
      const acts = Boolean(node.actions?.length), within = dialog || node.role === 'dialog';
      const names = [plainText(node.name), plainText(node.value)];
      if (node.ref && !node.note && names.some(name => name.includes(needle))) found.push({ node, exact: names.includes(needle), acts, inside, dialog: within });
      walk(node.children ?? [], inside || acts, within);
    }
  };
  walk(nodes, false, false);
  if (any) { const exact = found.filter(item => item.exact); return (exact.length ? exact : found).map(item => item.node); }
  const open = found.filter(item => item.dialog);
  const pool = open.length ? open : found;
  const meanings = [true, false].flatMap(exact => [pool.filter(item => item.exact === exact && item.acts), pool.filter(item => item.exact === exact && item.inside), pool.filter(item => item.exact === exact)]);
  return (meanings.find(items => items.length) ?? []).map(item => item.node);
}

/** What tells apart elements that share a name: the nearest other text and the place. @param {any} node @param {any[]} nodes */
export function whereabouts(node, nodes) {
  const at = center(node.rect);
  const away = (/** @type {any} */ other) => Math.hypot(center(other.rect).x - at.x, center(other.rect).y - at.y);
  const inside = new Set(flatten(node.children ?? []));
  const [near] = flatten(nodes).filter(other => other.name && other.name !== node.name && other.rect && !inside.has(other) && !flatten(other.children ?? []).includes(node)).sort((a, b) => away(a) - away(b));
  return `${near ? `perto de "${near.name}", ` : ''}em ${Math.round(at.x)},${Math.round(at.y)}`;
}
