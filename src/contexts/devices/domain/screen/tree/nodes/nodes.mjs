// @ts-check
// Reading a unified screen tree. Pure: no IO, no clock.
import { plainText } from '../../../../../../shared/text/plain/plain-text.mjs';
import { TICKING } from '../../facts/screen-facts.constants.mjs';
import { centreOf } from '../../facts/screen-geometry.mjs';
import { CONTENT_BAND } from './tree.constants.mjs';

/** Every node, depth first. @param {any[]} nodes @returns {any[]} */
export const flatten = nodes => nodes.flatMap(node => [node, ...flatten(node.children ?? [])]);

/** Nodes whose name or value contains the text (any case, with or without accents) and, when asked, with that role. @param {any[]} nodes @param {{ text?: string, role?: string }} query */
export function filterNodes(nodes, { text, role }) {
  const needle = plainText(text);
  return flatten(nodes).filter(node => !node.note && (!role || node.role === role) &&
    (!needle || plainText(node.name).includes(needle) || plainText(node.value).includes(needle))).map(node => ({ ...node, children: [] }));
}

/** @param {any[]} nodes @param {string} ref */
export function findSubtree(nodes, ref) {
  for (const node of nodes) {
    if (node.ref === ref) return node;
    const inside = findSubtree(node.children ?? [], ref);
    if (inside) return inside;
  }
  return undefined;
}

const steady = (/** @type {string | undefined} */ text) => text && !TICKING.test(text) ? text : '';

/** What the middle of the screen shows, but for clocks and percentages: same text, same place twice in a row means the content ended. @param {any[]} nodes @param {{ h: number }} [screen] */
export function contentSignature(nodes, screen) {
  const [top, bottom] = CONTENT_BAND;
  return flatten(nodes).filter(node => !node.note && (!screen?.h || (centreOf(node.rect).y >= screen.h * top && centreOf(node.rect).y <= screen.h * bottom)))
    .map(node => `${node.role}|${steady(node.name)}|${steady(node.value)}|${node.rect.x},${node.rect.y},${node.rect.w},${node.rect.h}`).join('\n');
}
