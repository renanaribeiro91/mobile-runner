// @ts-check
import { plainText } from './plain-text.mjs';

/**
 * Whether a text says what was asked, in whole words: "Pagar" is not in "Apagar conta", "Sim" is not in "Simular", "aprovado" is neither in "Reprovado" nor in "Não aprovado".
 * A part of a word means another thing, and a touch or a check cannot be made on it. @param {unknown} text @param {unknown} asked
 */
export function hasWords(text, asked) {
  const said = plainText(text), words = plainText(asked);
  if (!words) return true;
  for (let at = said.indexOf(words); at >= 0; at = said.indexOf(words, at + 1)) {
    const joined = (/** @type {string} */ pair) => /^[\p{L}\p{N}]{2}$/u.test(pair);
    const before = said.slice(0, at), end = at + words.length;
    if (!joined(before.slice(-1) + words[0]) && !joined(said.slice(end - 1, end + 1)) && !/(^|[^\p{L}\p{N}])nao $/u.test(before)) return true;
  }
  return false;
}
