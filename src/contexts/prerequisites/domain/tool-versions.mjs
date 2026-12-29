// @ts-check
const partsOf = (/** @type {string} */ version) => version.split('.').map(part => Number.parseInt(part, 10) || 0);

/** Whether `candidate` is a later version than `current`, number by number. @param {string} candidate @param {string} current */
export function isNewer(candidate, current) {
  const [a, b] = [partsOf(candidate), partsOf(current)];
  for (let at = 0; at < Math.max(a.length, b.length); at++) if ((a[at] ?? 0) !== (b[at] ?? 0)) return (a[at] ?? 0) > (b[at] ?? 0);
  return false;
}

/** The version of an Android Studio as Google writes it, from its build number: AI-262.10968.63.2623.17261753 is the 2026.2.3. @param {string} build */
export function studioVersion(build) {
  const release = /^(?:AI-)?\d+\.\d+\.\d+\.(\d{2})(\d)(\d)\d*\./.exec(build);
  return release ? `20${release[1]}.${release[2]}.${release[3]}` : null;
}
