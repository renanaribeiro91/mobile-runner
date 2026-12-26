// @ts-check
import { CHAIN } from './code-path.constants.mjs';
import { escaped } from './code-brackets.mjs';

/** @typedef {import('./code-methods.mjs').Piece} Piece */

/** The names a file brings from others. @param {string} source */
function importedNames(source) {
  const names = new Set();
  for (const [, clause] of source.matchAll(/\bimport\s+(?!type\b)([^'";]+?)\s+from\s*['"]/g)) {
    for (const part of clause.replace(/[{}]/g, ',').split(',')) { const name = /([\w$]+)\s*$/.exec(part.replace(/\btype\s+/, ''))?.[1]; if (name) names.add(name); }
  }
  return [...names];
}

/**
 * What a piece of a file uses from other files: the name and, when it is a service held in a field, the methods called on it. `actions` are what it sends to a store.
 * @param {string} source @param {Piece[]} pieces @returns {{ uses: Map<string, string[]>, actions: string[] }}
 */
export function usedNames(source, pieces) {
  const text = pieces.map(piece => source.slice(piece.from, piece.to)).join('\n');
  /** @type {Map<string, string[]>} */
  const uses = new Map();
  for (const name of importedNames(source)) {
    const fields = [...source.matchAll(new RegExp(`([\\w$]+)\\s*[!?]?\\s*(?::\\s*${escaped(name)}\\b|=\\s*(?:inject\\(\\s*${escaped(name)}\\b|new\\s+${escaped(name)}\\b|${escaped(name)}\\())`, 'g'))].map(match => match[1]);
    const methods = [name, ...fields].flatMap(holder => [...text.matchAll(new RegExp(`(?<![\\w$])${escaped(holder)}\\s*[!?]?\\.\\s*([\\w$]+)\\s*(?:<[^>\\n]*>)?\\(`, 'g'))].map(match => match[1]));
    if (methods.length) uses.set(name, [...new Set(methods)]);
    else if (new RegExp(`(?<![\\w$.])${escaped(name)}\\s*(?:<[^>\\n]*>)?\\(`).test(text)) uses.set(name, [name]);
  }
  const actions = [...text.matchAll(/\bdispatch\s*\(\s*(?:\{\s*type\s*:\s*)?([\w$]+(?:\.[\w$]+)*)/g)].map(match => match[1]);
  return { uses, actions: [...new Set(actions)] };
}

const memberOf = (/** @type {string} */ chain) => chain.split(/\??\./).pop() ?? '';

/** The text a name is given in a file: `listar: '/pedidos'`, `BASE = "/v1"`. Of several, the one after the group it is in. @param {string} source @param {string} chain */
export function writtenText(source, chain) {
  const names = chain.split(/\??\./), group = names.length > 2 ? source.search(new RegExp(`(?<![\\w$])${escaped(names[names.length - 2])}\\s*[:=]`)) : -1;
  const value = new RegExp(`(?<![\\w$])['"]?${escaped(memberOf(chain))}['"]?\\s*(?::\\s*string\\s*)?[:=]\\s*(['"\`])([^'"\`\\n]+)\\1`);
  return value.exec(source.slice(Math.max(0, group)))?.[2] ?? value.exec(source)?.[2];
}

/** The names of an address that another file may give a text to. @param {string} expression @param {string} source */
export function namesToFind(expression, source) {
  const code = expression.replace(/'[^'\n]*'|"[^"\n]*"/g, ' ').replace(/`(?:[^`\\]|\\.)*`/g, text => [...text.matchAll(/\$\{([^}]*)\}/g)].map(match => match[1]).join(' '));
  return [...code.matchAll(CHAIN)].map(match => match[1]).filter(chain => /^[A-Z]/.test(chain) && writtenText(source, chain) === undefined);
}

/** An address written in the code, with what changes from one call to the next as `:x`. @param {string} expression @param {string} source @param {Map<string, string>} [elsewhere] what other files give the names */
export function addressOf(expression, source, elsewhere = new Map()) {
  const textFor = (/** @type {string} */ chain) => { const clean = chain.replace(/^this\??\./, ''); return elsewhere.get(clean) ?? writtenText(source, clean) ?? ':x'; };
  const parts = [...expression.matchAll(/`((?:[^`\\]|\\.)*)`|'([^'\n]*)'|"([^"\n]*)"|([\w$]+(?:\??\.[\w$]+)*)(\()?/g)].map(([, template, single, double, chain, called]) => template !== undefined
    ? template.replace(/\$\{\s*([\w$.?]+)\s*\}/g, (_all, inner) => textFor(inner)) : single ?? double ?? (called ? ':x' : textFor(chain)));
  const path = parts.join('').replace(/\$\{[^}]*\}/g, ':x').replace(/^[a-z]+:\/\/[^/]+/i, '').replace(/^(?::x)+(?=[\w/])/, '').split(/[?#]/)[0].replace(/(?::x)+/g, ':x');
  return /[\w-]*\/[\w-]|^\/?[a-z][\w-]*$/i.test(path) ? path.replace(/^(?!\/)/, '/') : undefined;
}
