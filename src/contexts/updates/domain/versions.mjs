// @ts-check
// Versions are tags vX.Y.Z of the product's repository.
import { RunnerError } from '../../../shared/domain/errors/errors.mjs';
import { VERSION } from '../application/updates.constants.mjs';

/** Strict X.Y.Z comparison (numeric per part); throws on anything else. */
export function compareVersions(a, b) {
  const left = parseVersion(a), right = parseVersion(b);
  for (let index = 0; index < 3; index++) if (left[index] !== right[index]) return left[index] < right[index] ? -1 : 1;
  return 0;
}
export function parseVersion(value) {
  const match = VERSION.exec(String(value ?? ''));
  if (!match) throw new RunnerError('UPDATE_VERSION_INVALID', { value: String(value).slice(0, 40) });
  return match.slice(1).map(Number);
}

/** The same version is already being prepared: asking again starts nothing, so the window never sees a second preparation fail as busy. @param {{ version?: string, step?: string }} state @param {string} version */
export const preparingNow = (state, version) => state.version === version && !['idle', 'ready', 'failed', 'applied'].includes(state.step ?? 'idle');
