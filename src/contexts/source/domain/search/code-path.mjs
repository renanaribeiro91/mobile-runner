// @ts-check
import { HANDLER, TAGS_BACK, VARIABLE } from './code-path.constants.mjs';
import { escaped, closing } from './code-brackets.mjs';

/** @typedef {import('./code-methods.mjs').Piece} Piece */

/** The part of a file that runs when an action is sent to the store: the effect or the saga that listens for it, not the ones that send it. @param {string} source @param {string} action @returns {Piece[]} */
export function listenersOf(source, action) {
  const heard = new RegExp(`\\b(?:ofType|take|takeLatest|takeEvery|takeLeading)\\s*(?:<[^(]*>)?\\(`, 'g');
  return [...source.matchAll(heard)].flatMap(match => {
    const open = match.index + match[0].length - 1;
    if (!new RegExp(`(?<![\\w$.])${escaped(action)}(?![\\w$])`).test(source.slice(open, closing(source, open)))) return [];
    const effect = source.lastIndexOf('createEffect(', match.index), end = effect < 0 ? -1 : closing(source, effect + 'createEffect'.length);
    return [end > match.index ? { from: effect, to: end } : { from: match.index, to: closing(source, open) }];
  });
}

/** What the element on a line of a template calls when it is used, or the one around it: `(click)="cancelar(pedido)"`, `onClick={cancelar}`. @param {string} source @param {number} line */
export function handlersNear(source, line) {
  const end = source.split('\n').slice(0, line).join('\n').length;
  const from = Math.max(0, end - 2000), tags = [...source.slice(from, end).matchAll(/<([A-Za-z][\w.-]*)/g)].reverse().slice(0, TAGS_BACK);
  for (const tag of tags) {
    const start = from + (tag.index ?? 0);
    if (new RegExp(`</${escaped(tag[1])}\\s*>`).test(source.slice(start, end).split('\n').slice(0, -1).join('\n'))) continue;
    const opening = /^<[\s\S]*?[^=]>/.exec(source.slice(start, start + 2000))?.[0] ?? '';
    const names = [...new Set([...opening.matchAll(HANDLER)].map(match => match[1]))];
    if (names.length) return names;
  }
  return [];
}

/** Which screen a route line opens: the file it loads or the name of the component. @param {string} source @param {number} line */
export function routeTarget(source, line) {
  const near = source.split('\n').slice(line - 1, line + 4).join('\n').split(/\n\s*\{\s*path\s*:/)[0];
  const file = /\bimport\(\s*['"](\.[^'"]+)/.exec(near)?.[1];
  const component = /\bcomponent\s*:\s*([\w$]+)|\belement\s*[:=]\s*\{?\s*<([\w$]+)/.exec(near);
  return file ? { file } : component ? { component: component[1] ?? component[2] } : undefined;
}

const partsOf = (/** @type {string} */ address) => address.split('/').filter(Boolean);

/** In a file whose class answers for the start of an address, the line of the method that answers for the rest. @param {string} source @param {{ verb?: string, address: string }} call @param {string} prefix what the class line says */
export function methodRoute(source, { verb, address }, prefix) {
  const said = partsOf(prefix), all = partsOf(address);
  const start = all.findIndex((_part, at) => said.every((part, index) => VARIABLE.test(part) || part === all[at + index]));
  if (start < 0) return undefined;
  const rest = all.slice(start + said.length);
  const lines = source.split('\n');
  const answers = lines.findIndex(text => {
    const match = /@(Get|Post|Put|Patch|Delete|All)(?:Mapping)?\s*(?:\(\s*(?:(?:value|path)\s*=\s*)?(?:['"`]([^'"`]*)['"`])?)?|\[Http(Get|Post|Put|Patch|Delete)(?:\(\s*"([^"]*)")?/i.exec(text);
    if (!match || (verb && !/^all$/i.test(match[1] ?? '') && (match[1] ?? match[3]).toUpperCase() !== verb)) return false;
    const own = partsOf(match[2] ?? match[4] ?? '');
    return own.length === rest.length && own.every((part, at) => VARIABLE.test(part) || VARIABLE.test(rest[at]) || part === rest[at]);
  });
  return answers < 0 ? undefined : answers + 1;
}
