// @ts-check
const same = (/** @type {unknown} */ a, /** @type {unknown} */ b) => a === b || JSON.stringify(a) === JSON.stringify(b);
const isTree = (/** @type {unknown} */ value) => value !== null && typeof value === 'object';

/**
 * What changed between two states of a store, as paths: added, removed and changed leaves (a changed array or object is walked, never compared as a blob).
 * @param {unknown} before @param {unknown} after @param {string} [at] @param {{ path: string, kind: 'added' | 'removed' | 'changed', before?: unknown, after?: unknown }[]} [out]
 * @returns {{ path: string, kind: 'added' | 'removed' | 'changed', before?: unknown, after?: unknown }[]}
 */
export function diffState(before, after, at = '', out = []) {
  if (same(before, after)) return out;
  if (!isTree(before) || !isTree(after) || Array.isArray(before) !== Array.isArray(after)) { out.push({ path: at || '(raiz)', kind: 'changed', before, after }); return out; }
  const keys = new Set([...Object.keys(/** @type {object} */ (before)), ...Object.keys(/** @type {object} */ (after))]);
  for (const key of keys) {
    const path = at ? (Array.isArray(before) ? `${at}[${key}]` : `${at}.${key}`) : key;
    const left = /** @type {any} */ (before)[key]; const right = /** @type {any} */ (after)[key];
    if (!(key in /** @type {object} */ (before))) out.push({ path, kind: 'added', after: right });
    else if (!(key in /** @type {object} */ (after))) out.push({ path, kind: 'removed', before: left });
    else diffState(left, right, path, out);
  }
  return out;
}
