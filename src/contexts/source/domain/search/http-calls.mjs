// @ts-check
import { CALL, CLIENT } from './code-path.constants.mjs';
import { escaped, lineAt, closing } from './code-brackets.mjs';

/** @typedef {import('./code-methods.mjs').Piece} Piece */

/** What a local name of the same method was given before the call: `const url = …`. @param {string} expression @param {string} before */
function spelledOut(expression, before) {
  if (!/^[\w$]+$/.test(expression)) return expression;
  const given = [...before.matchAll(new RegExp(`(?:const|let|var)\\s+${escaped(expression)}\\s*(?::\\s*[\\w$]+\\s*)?=\\s*([^;]+?)\\s*(?:;|\\n\\s*(?:const|let|return|this|if)\\b)`, 'g'))].pop()?.[1];
  return given ?? expression;
}

/** The HTTP calls in a piece of a file. `written` is the address as the code writes it. @param {string} source @param {Piece[]} pieces @returns {{ line: number, verb?: string, written: string }[]} */
export function httpCalls(source, pieces) {
  const calls = new Map();
  for (const { from, to } of pieces) {
    const text = source.slice(from, to);
    for (const match of text.matchAll(CALL)) {
      const [whole, receiver = '', dot, word] = match;
      const client = CLIENT.test(receiver) || (!dot && /^(fetch|ajax|request)$/i.test(word));
      const open = from + (match.index ?? 0) + whole.length - 1, inside = source.slice(open + 1, closing(source, open)).trim();
      if (!client && !/^(?:[\w$.]+\s*\+\s*)?['"`][^'"`]*\//.test(inside)) continue;
      const byObject = /^\{/.test(inside) ? firstArgument(/\burl\s*:\s*([\s\S]*)/.exec(inside)?.[1] ?? '') : undefined;
      const first = byObject || firstArgument(/^request$/i.test(word) && /^['"](?:GET|POST|PUT|PATCH|DELETE)['"]\s*,/i.test(inside) ? inside.slice(inside.indexOf(',') + 1) : inside);
      const verb = /^(get|post|put|patch|delete)$/i.test(word) ? word : /\bmethod\s*:\s*['"](\w+)/.exec(inside)?.[1] ?? /^['"](\w+)['"]\s*,/.exec(inside)?.[1] ?? (/^fetch$/i.test(word) ? 'get' : undefined);
      const at = lineAt(source, open);
      calls.set(at, { line: at, ...(verb ? { verb: verb.toUpperCase() } : {}), written: spelledOut((first ?? '').trim(), text.slice(0, match.index)).replace(/\s+/g, ' ') });
    }
  }
  return [...calls.values()];
}

/** @param {string} text */
function firstArgument(text) {
  let depth = 0, quote = '';
  for (let at = 0; at < text.length; at++) {
    const char = text[at];
    if (quote) { if (char === quote) quote = ''; continue; }
    if (char === '"' || char === "'" || char === '`') quote = char;
    else if ('([{'.includes(char)) depth++;
    else if (')]}'.includes(char)) { if (--depth < 0) return text.slice(0, at); }
    else if (char === ',' && !depth) return text.slice(0, at);
  }
  return text;
}
