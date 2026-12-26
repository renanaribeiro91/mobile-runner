// @ts-check
// What the Runner remembers of an app's screens: the paths that worked and the notices that may be closed on the way. Pure: no IO, no clock.
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { plainText } from '../../../../shared/text/plain/plain-text.mjs';
import { flatten } from '../screen/tree/nodes/nodes.mjs';
import { MAX_NOTICES, MAX_PATHS, PATH_ACTIONS, PATH_FIELDS, PATH_KEYS, PERSONAL, WRITES } from './known-screens.constants.mjs';
import { namedNodes } from '../screen/tree/sources/named-nodes.mjs';

/** @typedef {import('./known-screen.d.mts').KnownStep} KnownStep @typedef {import('./known-screen.d.mts').KnownPath} KnownPath */
/** @typedef {import('./known-screen.d.mts').KnownNotice} KnownNotice @typedef {import('./known-screen.d.mts').KnownScreens} KnownScreens */

const writes = (/** @type {string} */ text) => WRITES.test(plainText(text));
const personal = (/** @type {string} */ text) => PERSONAL.test(plainText(text));
const sentence = (/** @type {string} */ reason) => ({ reason: `${reason[0].toUpperCase()}${reason.slice(1)}.` });
const notSaved = (/** @type {string} */ reason) => new RunnerError('PATH_NOT_SAVED', sentence(reason));
const notClosed = (/** @type {string} */ reason) => new RunnerError('NOTICE_REFUSED', sentence(reason));
const full = (/** @type {string} */ reason) => new RunnerError('KNOWN_SCREENS_FULL', sentence(`${reason}. Peça ao agente para apagar um e tente de novo`));
const same = (/** @type {string} */ one, /** @type {string} */ other) => plainText(one) === plainText(other);

/** Every text a step would keep. @param {KnownStep} step @returns {string[]} */
const textsOf = step => [step.target, step.near, step.inside, step.expect, step.until?.text, ...(step.wait ? [step.wait, ...(step.wait.any ?? [])].flatMap(item => [item.text, item.name, item.url]) : [])].filter(Boolean);

/** A title that says where one is: a cut one or one with a person's data says nothing that can be kept. @param {string | undefined} title */
export const placeName = title => title && !title.endsWith('…') && !personal(title) ? title : undefined;

/**
 * The path a set of steps that worked leaves: each step by the name of what it touches and what must appear. It is refused, with what to do, when it could not be repeated or should not be: a typed text, a place that is only a point, a button that records something, a person's data.
 * @param {{ name: string, steps: KnownStep[], from?: string, to?: string, savedAt: string }} done @returns {KnownPath}
 */
export function pathFrom({ name, steps, from, to, savedAt }) {
  if (personal(name)) throw notSaved('o nome parece ter um dado pessoal; use o nome da tela');
  for (const [index, step] of steps.entries()) {
    const at = `o passo ${index + 1} `;
    if (step.action === 'type' || step.action === 'clear') throw notSaved(`${at}digita um texto, e o Runner não guarda o que foi digitado; salve só a parte depois dele`);
    if (step.action && (!PATH_ACTIONS.has(step.action) || (step.action === 'press' && !PATH_KEYS.has(step.key)))) throw notSaved(`${at}não é um toque, uma rolagem ou uma espera`);
    if (step.ref || step.at || step.wait?.ref || (['tap', 'long_press'].includes(step.action) && !step.target)) throw notSaved(`${at}não diz o nome do elemento; use target`);
    if (step.target && writes(step.target)) throw notSaved(`${at}toca em "${step.target}", que grava, apaga ou aceita algo; isso é sempre feito na hora, a pedido da pessoa`);
    if (textsOf(step).some(personal)) throw notSaved(`${at}tem um número ou um dado pessoal; use um texto fixo da tela`);
  }
  const kept = steps.map(step => Object.fromEntries(PATH_FIELDS.filter(field => step[field] !== undefined).map(field => [field, step[field]])));
  const last = kept[kept.length - 1];
  if (!last.expect && !last.wait) { if (!to) throw notSaved('não dá para saber que chegou; ponha expect no último passo, com um texto da tela final'); last.expect = to; }
  return { name: name.trim(), steps: kept, ...(from ? { from } : {}), savedAt };
}

/** @param {KnownScreens} known @param {KnownPath} path @returns {KnownScreens} */
export function withPath(known, path) {
  const others = known.paths.filter(item => !same(item.name, path.name));
  if (others.length >= MAX_PATHS) throw full(`este projeto já tem ${MAX_PATHS} caminhos salvos`);
  return { ...known, paths: [...others, path] };
}

/** The path of that name, or the only one whose name has it. @param {KnownScreens} known @param {string} name */
export function pathNamed(known, name) {
  const near = known.paths.filter(path => plainText(path.name).includes(plainText(name)));
  return known.paths.find(path => same(path.name, name)) ?? (near.length === 1 ? near[0] : undefined);
}

const canAct = (/** @type {any[]} */ nodes, /** @type {KnownStep} */ step) => { const found = namedNodes(nodes, step.target, { near: step.near, inside: step.inside }); return found.length === 1 && found[0].role !== 'heading' && same(found[0].name ?? found[0].value ?? '', step.target); };

/**
 * Which step to begin with on the screen there is now: the first one at the place the path leaves from, else the first whose element is on the screen. Undefined when the path does not pass by here.
 * @param {KnownPath} path @param {any[]} nodes @param {string | undefined} title
 */
export function stepFrom(path, nodes, title) {
  if (path.from && title && same(path.from, title)) return 0;
  const found = path.steps.findIndex(step => step.target && canAct(nodes, step));
  const first = path.steps.findIndex(step => step.target);
  return found < 0 ? first < 0 ? 0 : undefined : found === first ? 0 : found;
}

/** @param {KnownScreens} known @param {{ id: string, see: string, tap: string }} notice @returns {KnownScreens} a notice is always born off */
export function withNotice(known, { id, see, tap }) {
  if (writes(tap) || writes(see)) throw notClosed('o aviso ou o botão grava, apaga, compra ou aceita algo; o Runner só fecha avisos informativos');
  if (personal(see) || personal(tap)) throw notClosed('o texto tem um número ou um dado pessoal; use um trecho fixo do aviso');
  if (known.notices.some(item => same(item.see, see))) throw notClosed('este aviso já está na lista');
  if (known.notices.length >= MAX_NOTICES) throw full(`este projeto já tem ${MAX_NOTICES} avisos`);
  return { ...known, notices: [...known.notices, { id, see: see.trim(), tap: tap.trim(), on: false }] };
}

const says = (/** @type {any} */ node, /** @type {string} */ text) => [node.name, node.value].some(name => name && plainText(name).includes(plainText(text)));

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
