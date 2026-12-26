// @ts-check
// How one file leads to the next, read from its text: what a method calls, which import that is, which address a call goes to. Pure: no IO.

export const escaped = (/** @type {string} */ text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const lineAt = (/** @type {string} */ source, /** @type {number} */ at) => source.slice(0, at).split('\n').length;

/** Where the bracket opened at `from` closes; strings are skipped, so a bracket inside one does not count. @param {string} source @param {number} from */
export function closing(source, from) {
  const open = source[from], close = open === '{' ? '}' : ')';
  let depth = 0;
  for (let at = from; at < source.length; at++) {
    const char = source[at];
    if (char === '"' || char === "'") { for (at++; at < source.length && source[at] !== char && source[at] !== '\n'; at++) if (source[at] === '\\') at++; }
    else if (char === '/' && source[at + 1] === '/') { while (at < source.length && source[at] !== '\n') at++; }
    else if (char === open) depth++;
    else if (char === close && --depth === 0) return at;
  }
  return source.length;
}
