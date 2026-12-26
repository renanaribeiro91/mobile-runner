// @ts-check
// What a reading says about the screen, in a few words: its title, the open dialog, what came and went, what is at a point. Pure: no IO, no clock.
import { plainText } from '../../../../../shared/text/plain/plain-text.mjs';
import { flatten } from '../tree/nodes/nodes.mjs';
import { CHANGE_NAMES, CHANGE_TEXT, SHORT_WORD, TICKING } from './screen-facts.constants.mjs';

const short = (/** @type {string} */ text) => text.length > CHANGE_TEXT ? `${text.slice(0, CHANGE_TEXT - 1)}…` : text;
const nameIn = (/** @type {any[]} */ nodes) => flatten(nodes).find(node => node.name)?.name;

/** @param {any[]} nodes @returns {{ titulo?: string, dialogo?: string }} */
export function screenHead(nodes) {
  const all = flatten(nodes);
  const dialog = all.find(node => node.role === 'dialog');
  const title = all.find(node => node.role === 'heading' && node.name)?.name ?? nameIn(all.filter(node => node.role === 'toolbar'));
  return { ...(title ? { titulo: short(title) } : {}), ...(dialog ? { dialogo: short(dialog.name ?? nameIn(dialog.children ?? []) ?? 'sem título') } : {}) };
}

const namesOf = (/** @type {any[]} */ nodes) => new Set(flatten(nodes).filter(node => !node.note && node.role !== 'keyboard' && node.name && !TICKING.test(node.name)).map(node => node.name));
const list = (/** @type {string[]} */ names) => names.length > CHANGE_NAMES ? [...names.slice(0, CHANGE_NAMES).map(short), `mais ${names.length - CHANGE_NAMES}`] : names.map(short);

/** What is on the second reading and was not on the first, and the other way around. @param {any[]} before @param {any[]} after @returns {{ entrou?: string[], saiu?: string[] }} */
export function screenDiff(before, after) {
  const old = namesOf(before), now = namesOf(after);
  const came = [...now].filter(name => !old.has(name)), left = [...old].filter(name => !now.has(name));
  return { ...(came.length ? { entrou: list(came) } : {}), ...(left.length ? { saiu: list(left) } : {}) };
}

/** The smallest element with a name under the point. @param {any[]} nodes @param {{ x: number, y: number }} point */
export function atPoint(nodes, { x, y }) {
  return flatten(nodes).filter(({ name, rect }) => name && rect && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h)
    .sort((a, b) => a.rect.w * a.rect.h - b.rect.w * b.rect.h)[0];
}

/** The element whose name shares the most words with the text, when any does. @param {any[]} nodes @param {string} text */
export function closestTo(nodes, text) {
  const words = plainText(text).split(/\s+/).filter(word => word.length > SHORT_WORD);
  const score = (/** @type {any} */ node) => { const name = plainText(`${node.name ?? ''} ${node.value ?? ''}`); return words.filter(word => name.includes(word)).length; };
  return flatten(nodes).filter(node => node.name || node.value).map(node => ({ node, points: score(node) })).filter(item => item.points).sort((a, b) => b.points - a.points || (a.node.name ?? '').length - (b.node.name ?? '').length)[0]?.node;
}

const acts = (/** @type {any} */ node) => node.actions?.includes('tap');
const own = (/** @type {any[]} */ nodes) => nodes.flatMap(node => acts(node) ? [] : [node.name, ...own(node.children ?? [])]).filter(Boolean);

/** Something that can be acted on and has no name takes the one of the texts inside it, as the person reads it. What a button inside it says is the button's: with it, one name would mean two elements. @param {any[]} nodes @returns {any[]} */
export const nameFromInside = nodes => nodes.map(node => {
  const children = nameFromInside(node.children ?? []);
  if (node.name || !acts(node) || node.role === 'textbox') return { ...node, children };
  const name = [...new Set(own(children))].slice(0, CHANGE_NAMES).join(' · ');
  return { ...node, ...(name ? { name } : {}), children };
});
