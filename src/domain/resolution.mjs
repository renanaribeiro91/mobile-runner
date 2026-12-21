// @ts-check
/** Finding the thing a person named, the same way for projects, environments, variants, devices and sessions. */

export const fold = (/** @type {unknown} */ value) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/[^a-z0-9]+/g, '');
export const words = (/** @type {unknown} */ value) => String(value ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z0-9]+/).filter(Boolean);
/** @typedef {{ id: string, name?: string, folder?: string }} Named */
export const label = (/** @type {Named} */ item) => item.name && item.name !== item.id ? `${item.id} (${item.name})` : item.id;
export const optionList = (/** @type {Named[]} */ items) => items.map(label).join('; ');
const GENERIC = new Set(['app', 'apps', 'aplicativo', 'projeto', 'sessao', 'session', 'runner']);
/** The person's words without the ones that name no project but the act ("sessão", "app"). */
const meaningful = (/** @type {unknown} */ value) => words(value).filter(word => !GENERIC.has(word));

/** Edits (insert, delete, replace, swap of neighbours) between two words, to tell a typo from another name. @param {string} a @param {string} b */
export function distance(a, b) {
  const rows = Array.from({ length: a.length + 1 }, (_, i) => Array.from({ length: b.length + 1 }, (_, j) => (i === 0 ? j : j === 0 ? i : 0)));
  for (let i = 1; i <= a.length; i += 1) for (let j = 1; j <= b.length; j += 1) {
    rows[i][j] = Math.min(rows[i - 1][j] + 1, rows[i][j - 1] + 1, rows[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) rows[i][j] = Math.min(rows[i][j], rows[i - 2][j - 2] + 1);
  }
  return rows[a.length][b.length];
}
/** A typo of a name, never another name: one edit from 5 letters, two from 9, and the same numbers ("pixel 7" is not "pixel 8"). @param {string} key @param {string} name */
const isTypo = (key, name) => key.length >= 5 && name.length >= 5 && key.replace(/\D/g, '') === name.replace(/\D/g, '') && distance(key, name) <= (key.length >= 9 ? 2 : 1);
const aliases = (/** @type {Named} */ item) => [item.id, item.name, item.folder].filter(Boolean);
const hasWords = (/** @type {string[]} */ haystack, /** @type {string[]} */ needle) => needle.length > 0 && haystack.some((_, start) => needle.every((word, index) => haystack[start + index] === word));

/**
 * Exact id, whole name (id, display name or checkout folder), whole words, then part of a name.
 * @param {string} term @param {Named[]} items
 * @returns {{ item: Named } | { many: Named[] } | { none: true }}
 */
export function resolveTerm(term, items) {
  const termWords = meaningful(term).length ? meaningful(term) : words(term);
  const key = termWords.join('');
  if (!key) return { none: true };
  const stages = [
    (/** @type {Named} */ item) => item.id === term,
    (/** @type {Named} */ item) => aliases(item).some(alias => fold(alias) === key),
    (/** @type {Named} */ item) => aliases(item).some(alias => hasWords(words(alias), termWords)),
    (/** @type {Named} */ item) => aliases(item).some(alias => fold(alias).includes(key)),
    (/** @type {Named} */ item) => aliases(item).some(alias => isTypo(key, fold(alias)) || words(alias).some(word => isTypo(key, word))),
  ];
  for (const matches of stages) {
    const found = items.filter(matches);
    if (found.length === 1) return { item: found[0] };
    if (found.length > 1) return { many: found };
  }
  return { none: true };
}


/** The item a longer phrase names by a whole word only that item has ("loja" among "Loja Móvel" and "Pagamentos"); a word two items share, or two items named, finds nothing: asking is better than guessing. @param {string} phrase @param {Named[]} items */
export function bestMatch(phrase, items) {
  const said = new Set(words(phrase));
  const tokens = items.map(item => new Set(aliases(item).flatMap(alias => words(alias)).filter(word => !GENERIC.has(word))));
  const named = items.filter((_, index) => [...tokens[index]].some(word => said.has(word) && tokens.every((other, again) => again === index || !other.has(word))));
  return named.length === 1 ? named[0] : null;
}
