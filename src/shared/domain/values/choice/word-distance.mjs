// @ts-check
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
export const isTypo = (key, name) => key.length >= 5 && name.length >= 5 && key.replace(/\D/g, '') === name.replace(/\D/g, '') && distance(key, name) <= (key.length >= 9 ? 2 : 1);
