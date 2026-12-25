// @ts-check
import { RunnerError } from '../../../shared/domain/errors/errors.mjs';

/** The steps an install goes through, in order; a file skips BUILDING. */
export const ACTIVE_ORDER = Object.freeze(['QUEUED', 'PREPARING', 'BUILDING', 'INSTALLING', 'VALIDATING']);
export const ACTIVE_STATES = Object.freeze(new Set(ACTIVE_ORDER));
/** UNKNOWN: the Runner restarted while it ran, so nobody knows how it ended. */
export const FINAL_STATES = Object.freeze(new Set(['DONE', 'FAILED', 'CANCELLED', 'UNKNOWN']));
/** After these the app is on its way to the device: asking to stop would only leave it half done. */
export const CANCELLABLE_STATES = Object.freeze(new Set(['QUEUED', 'PREPARING', 'BUILDING', 'VALIDATING']));
const LOG_LIMIT = 200;

/** @typedef {{ at: string, state: string, severity: 'info' | 'warn' | 'error', code?: string, message: string }} InstallLog */
/** @typedef {{ id: string, key: string, kind: 'branch' | 'file', platform: 'android' | 'ios', device: { id: string, name: string }, source: Record<string, any>, request: Record<string, any>, state: string, error?: string, errorDetail?: string, warning?: string, cleanupFailed?: boolean, installed?: Record<string, any>, log: InstallLog[], createdAt: string, updatedAt: string }} InstallOperation */

/** One device takes one install at a time: the same key waits, another one runs along. The key is the device's stable identity, so an emulator off (`avd:name`) and on (`emulator-5554`) is one device. */
export const operationKey = (/** @type {string} */ platform, /** @type {string} */ deviceId) => `${platform}:${deviceId}`;
export const isActive = (/** @type {{ state: string }} */ operation) => ACTIVE_STATES.has(operation.state);

const canonical = (/** @type {any} */ value) => JSON.stringify(value, (_, item) => item && typeof item === 'object' && !Array.isArray(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a.localeCompare(b))) : item);

/** The same thing asked again for the same device: the request says it (the source also grows with what the install learns, like the commit and the version), whatever order its fields came in. */
export const sameRequest = (/** @type {InstallOperation} */ a, /** @type {InstallOperation} */ b) => a.key === b.key && a.kind === b.kind && canonical(a.request) === canonical(b.request);

/** What asking for this install now would meet among the operations (newest first): the one in progress with exactly this request, and the latest that ended with it. */
export const metBy = (/** @type {Pick<InstallOperation, 'key' | 'kind' | 'request'>} */ asked, /** @type {InstallOperation[]} */ operations) => {
  const same = operations.filter(item => sameRequest(item, /** @type {InstallOperation} */ (asked)));
  return { running: same.find(isActive) ?? null, last: same.find(item => !isActive(item)) ?? null };
};

/** @param {Omit<InstallOperation, 'state' | 'log' | 'createdAt' | 'updatedAt' | 'key'> & { identity?: string }} fields @param {string} at @returns {InstallOperation} */
export const newOperation = ({ identity, ...fields }, at) => ({ ...fields, key: operationKey(fields.platform, identity ?? fields.device.id), state: 'QUEUED', log: [], createdAt: at, updatedAt: at });

/**
 * The next state of an operation: forward along the steps, DONE only after validating, and FAILED, CANCELLED or UNKNOWN from any step still running.
 * A finished operation never changes.
 * @param {InstallOperation} operation @param {string} next @param {string} at @param {Partial<InstallOperation>} [fields]
 * @returns {InstallOperation}
 */
export function advance(operation, next, at, fields = {}) {
  const from = ACTIVE_ORDER.indexOf(operation.state), to = ACTIVE_ORDER.indexOf(next);
  const valid = from >= 0 && (FINAL_STATES.has(next) ? next !== 'DONE' || operation.state === 'VALIDATING' : to > from);
  if (!valid) throw new RunnerError('INSTALL_TRANSITION_INVALID', { from: operation.state, to: next });
  return { ...operation, ...fields, state: next, updatedAt: at };
}

/** @param {InstallOperation} operation @param {Omit<InstallLog, 'at' | 'state'>} entry @param {string} at @returns {InstallOperation} */
export const record = (operation, entry, at) => ({ ...operation, updatedAt: at, log: [...operation.log, { at, state: operation.state, ...entry }].slice(-LOG_LIMIT) });

/** What the person is told when the app was installed but did not stay open: it opened and closed by itself, or it could not be opened at all. */
export const openWarning = (/** @type {string | undefined} */ code) => code === 'APP_CRASHED' ? 'INSTALL_OPENED_AND_CLOSED' : 'INSTALL_NOT_OPENED';
