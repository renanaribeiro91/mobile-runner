// @ts-check
import { createHash, createHmac } from 'node:crypto';
import { requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { COMMIT_SHA, DIGEST } from '../../../../shared/domain/values/state/digests.constants.mjs';

export function canonical(value) {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key =>
    `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
}

function privateDigest(value, key) {
  requireCondition(Buffer.isBuffer(key) && key.length === 32, 'CONFIG_INVALID');
  return createHmac('sha256', key).update(canonical({ version: 1, value })).digest('hex');
}

/** Binds the contract, destinations and resolved inputs; only the hash leaves the core. */
export function computeConfigDigest(contract, fields, values, runProfile, key) {
  return privateDigest({
    contract, fields: fields.map(field => ({ name: field.key, destination: field.destination, value: values[field.key] })),
    ...(runProfile ? { runProfile } : {}),
  }, key);
}

/**
 * Keyed digests of each config input, so a stale plan can say what changed (contract, a value or the
 * profile) without revealing any value.
 */
export function configDigestParts(contract, fields, values, runProfile, key) {
  return {
    contract: privateDigest(contract, key),
    values: Object.fromEntries(fields.map(field => [field.key, privateDigest({ destination: field.destination, value: values[field.key] }, key)])),
    profile: privateDigest(runProfile ?? {}, key),
  };
}

/** Names of the inputs that differ between two configDigestParts results. */
export function changedConfigParts(before, after) {
  if (!before || !after) return [];
  const changed = [];
  for (const part of ['contract', 'profile']) if (before[part] !== after[part]) changed.push(part);
  for (const key of new Set([...Object.keys(before.values), ...Object.keys(after.values)])) if (before.values[key] !== after.values[key]) changed.push(`value:${key}`);
  return changed;
}

/** Digest protocol for a fully verified plan. Never persist materialized values. */
export function computeSessionPlanDigest(intent, { commitSha, dependencyKey: key, configDigest, sourceGraph, runnerSourceHash }) {
  requireCondition(COMMIT_SHA.test(commitSha) && DIGEST.test(key) && DIGEST.test(configDigest), 'PREFLIGHT_STALE');
  requireCondition((sourceGraph === undefined && runnerSourceHash === undefined) ||
    (sourceGraph?.schemaVersion === 1 && Number.isInteger(sourceGraph.inspectorVersion) && DIGEST.test(runnerSourceHash)), 'PREFLIGHT_STALE');
  return createHash('sha256').update(canonical({ intent, commitSha, dependencyKey: key, configDigest,
    ...(sourceGraph ? { sourceGraph, runnerSourceHash } : {}) })).digest('hex');
}
