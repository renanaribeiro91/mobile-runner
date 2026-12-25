import { requireCondition } from '../../../shared/domain/errors/errors.mjs';

const NUMERIC = /^v?(\d+)(?:\.(\d+))?(?:\.(\d+))?$/;
const RANGE = /^(>=|\^|~)?\s*(\d+(?:\.\d+){0,2})$/;
export const EXACT_VERSION = /^v?\d+\.\d+\.\d+$/;
const partsOf = version => version.replace(/^v/, '').split('.').map(Number);
const newerFirst = (a, b) => b[0] - a[0] || b[1] - a[1] || b[2] - a[2];

export const newestFirst = versions => [...versions].sort((a, b) => newerFirst(partsOf(a), partsOf(b)));

/** "20", "20.19", "v20.19.1": the numbers a project asked for; what it left out is undefined. */
export function parseVersion(requested) {
  const match = typeof requested === 'string' ? NUMERIC.exec(requested.trim()) : null;
  requireCondition(match, 'NODE_VERSION_UNRESOLVED');
  const [major, minor, patch] = match.slice(1).map(part => part === undefined ? undefined : Number(part));
  return { major, minor, patch };
}

/** What `engines.node` asks for: an operator the Runner knows (`>=`, `^`, `~`) or none, and the version. */
export function parseEngine(engine) {
  const match = RANGE.exec(engine.trim());
  requireCondition(match, 'NODE_VERSION_UNRESOLVED');
  return { operator: match[1], version: match[2] };
}

/** Whether a full version fits "20" or "20.19". */
export function matchesPartial({ major, minor }) {
  return version => { const [a, b] = partsOf(version); return a === major && (minor === undefined || b === minor); };
}

/** Whether a full version fits a range such as ">=20.1", "^18" or "~20.9.0", the way npm reads it. */
export function satisfiesRange(operator, requested) {
  const minimum = partsOf(requested), [major, minor = 0, patch = 0] = minimum;
  return version => {
    const [a, b, c] = partsOf(version);
    const atLeast = a > major || (a === major && (b > minor || (b === minor && c >= patch)));
    if (!atLeast || operator === '>=') return atLeast;
    if (operator === '~') return a === major && (minimum.length === 1 || b === minor);
    if (major > 0 || minimum.length === 1) return a === major;
    if (minor > 0 || minimum.length === 2) return a === 0 && b === minor;
    return a === 0 && b === 0 && c === patch;
  };
}

/** The full version to use: the one asked for, or the newest published one that fits it. */
export function selectNodeVersion(requested, index) {
  const wanted = parseVersion(requested);
  if (wanted.patch !== undefined) return `${wanted.major}.${wanted.minor}.${wanted.patch}`;
  requireCondition(Array.isArray(index), 'NODE_VERSION_UNRESOLVED');
  const [newest] = newestFirst(index.map(entry => entry.version ?? '').filter(version => EXACT_VERSION.test(version)).filter(matchesPartial(wanted)));
  requireCondition(newest, 'NODE_VERSION_UNRESOLVED');
  return partsOf(newest).join('.');
}
