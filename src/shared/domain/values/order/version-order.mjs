// @ts-check
const partsOf = (/** @type {string} */ version) => version.split('.').map(part => Number.parseInt(part, 10) || 0);

/** Whether `candidate` is a later version than `current`, number by number. @param {string} candidate @param {string} current */
export function isNewer(candidate, current) {
  const [a, b] = [partsOf(candidate), partsOf(current)];
  for (let at = 0; at < Math.max(a.length, b.length); at++) if ((a[at] ?? 0) !== (b[at] ?? 0)) return (a[at] ?? 0) > (b[at] ?? 0);
  return false;
}
