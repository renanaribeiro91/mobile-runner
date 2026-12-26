// @ts-check
import { NOT_METHODS } from './code-path.constants.mjs';
import { lineAt, closing } from './code-brackets.mjs';

/** @typedef {{ name?: string, from: number, to: number }} Piece a part of a file, by position */

/** The methods and functions of a file, each with where its body starts and ends. @param {string} source @returns {(Piece & { name: string })[]} */
function methodsOf(source) {
  const found = [];
  const head = /(?:^|[\n;{}])[ \t]*(?:export\s+)?(?:default\s+)?(?:(?:public|private|protected|static|override|async|readonly|get|set)\s+)*(?:function\s*\*?\s+)?(?:(?:const|let)\s+)?([\w$]+)\s*(?:=\s*(?:async\s*)?)?(?:<[^>\n]*>\s*)?\(/g;
  for (let match = head.exec(source); match; match = head.exec(source)) {
    if (NOT_METHODS.has(match[1])) continue;
    const params = closing(source, head.lastIndex - 1);
    const body = /^\)\s*(?::\s*[^;{}=]+)?\s*(?:=>\s*)?(\{)?/.exec(source.slice(params, params + 400));
    if (!body || (!body[1] && !body[0].includes('=>'))) continue;
    const start = params + body[0].length - (body[1] ? 1 : 0);
    const to = body[1] ? closing(source, start) : source.indexOf('\n', start) < 0 ? source.length : source.indexOf('\n', start);
    found.push({ name: match[1], from: match.index + match[0].indexOf(match[1]), to });
  }
  return found;
}

/** The innermost method a line is in. @param {string} source @param {number} line */
export function methodAt(source, line) {
  return methodsOf(source).filter(method => lineAt(source, method.from) <= line && lineAt(source, method.to) >= line).sort((a, b) => (a.to - a.from) - (b.to - b.from))[0]?.name;
}

/** The named methods plus the ones of the same file they call; nothing when none of them is there; the whole file when none is asked for. @param {string} source @param {string[] | undefined} names @returns {Piece[]} */
export function piecesFor(source, names) {
  const methods = methodsOf(source);
  /** @type {Set<string>} */
  const wanted = new Set();
  const add = (/** @type {string} */ name) => {
    if (wanted.has(name)) return;
    const own = methods.filter(method => method.name === name);
    if (!own.length) return;
    wanted.add(name);
    for (const method of own) for (const [, called] of source.slice(method.from + name.length, method.to).matchAll(/(?:\bthis\s*\.\s*|[^.\w$])([\w$]+)\s*\(/g)) add(called);
  };
  for (const name of names ?? []) add(name);
  return names ? methods.filter(method => wanted.has(method.name)) : [{ from: 0, to: source.length }];
}

/** The class this one takes its other methods from. @param {string} source */
export const baseClass = source => /\bclass\s+[\w$]+(?:<[^>{]*>)?\s+extends\s+([\w$]+)/.exec(source)?.[1];
