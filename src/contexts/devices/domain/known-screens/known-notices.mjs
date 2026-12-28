// @ts-check
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { hasWords } from '../../../../shared/text/plain/has-words.mjs';
import { plainText } from '../../../../shared/text/plain/plain-text.mjs';
import { flatten } from '../screen/tree/nodes/nodes.mjs';
import { MAX_NOTICES } from './known-screens.constants.mjs';
import { namedNodes } from '../screen/tree/sources/named-nodes.mjs';
import { writes, personal, sentence, full, same } from './known-screens.mjs';

/** @typedef {import('./known-screen.d.mts').KnownNotice} KnownNotice @typedef {import('./known-screen.d.mts').KnownScreens} KnownScreens */

const notClosed = (/** @type {string} */ reason) => new RunnerError('NOTICE_REFUSED', sentence(reason));

/** @param {KnownScreens} known @param {{ id: string, see: string, tap: string }} notice @returns {KnownScreens} a notice is always born off */
export function withNotice(known, { id, see, tap }) {
  if (writes(tap) || writes(see)) throw notClosed('o aviso ou o botão grava, apaga, compra ou aceita algo; o Runner só fecha avisos informativos');
  if (personal(see) || personal(tap)) throw notClosed('o texto tem um número ou um dado pessoal; use um trecho fixo do aviso');
  if (known.notices.some(item => same(item.see, see))) throw notClosed('este aviso já está na lista');
  if (known.notices.length >= MAX_NOTICES) throw full(`este projeto já tem ${MAX_NOTICES} avisos`);
  return { ...known, notices: [...known.notices, { id, see: see.trim(), tap: tap.trim(), on: false }] };
}

const says = (/** @type {any} */ node, /** @type {string} */ text) => [node.name, node.value].some(name => name && hasWords(name, text));

/** The smallest part of the screen that has both the text and the button: what the notice is. @param {any[]} nodes @param {KnownNotice} notice @returns {any} */
function noticeOn(nodes, notice) {
  for (const node of nodes) {
    const all = flatten([node]);
    if (!all.some(item => says(item, notice.see)) || !all.some(item => says(item, notice.tap))) continue;
    return noticeOn(node.children ?? [], notice) ?? node;
  }
  return undefined;
}

/** The button that closes a notice that is on the screen. None when the notice is not there, when more than one button has the name, or when the notice also offers something that records, erases, buys or accepts. @param {any[]} nodes with refs @param {KnownNotice} notice @returns {any} */
export function closerOf(nodes, notice) {
  const flat = flatten(nodes);
  if (!flat.some(node => says(node, notice.see))) return undefined;
  const area = noticeOn(nodes, notice), inside = area ? [area] : nodes;
  if (flatten(inside).some(node => [node.name, node.value].some(name => name && writes(name)))) return undefined;
  const buttons = namedNodes(inside, notice.tap).filter(node => node.actions?.includes('tap') && same(node.name ?? node.value ?? '', notice.tap));
  return buttons.length === 1 ? buttons[0] : undefined;
}
