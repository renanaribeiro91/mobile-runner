import { errorMessages } from '../../../../../../shared/domain/errors/error-messages.mjs';
import { RunnerError, requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { requiredFields } from '../../../../../projects/infrastructure/contracts/config-contracts.mjs';
import { changedConfigParts, computeConfigDigest, computeSessionPlanDigest, configDigestParts } from '../../../../domain/plan/plan-digest.mjs';
import { getPlanDigestKey } from '../../../../infrastructure/plan-digest-key.mjs';
import { COMMIT_SHA, DIGEST } from '../../../../../../shared/domain/values/state/digests.constants.mjs';

export function validatePlan(plan, intent, expected, previous) {
  // A plan that is no longer ready names the item that stopped it: the person sees that item's own reason, not a generic one.
  const stopped = Array.isArray(plan?.items) ? plan.items.find(item => !['ok', 'warn'].includes(item.status) && Object.hasOwn(errorMessages, item.code)) : undefined;
  if (stopped) throw new RunnerError(stopped.code, { item: stopped.id });
  requireCondition(plan?.status === 'READY' && DIGEST.test(plan.planDigest) &&
    Array.isArray(plan.items) && plan.items.length > 0 &&
    plan.items.every(item => ['ok', 'warn'].includes(item.status)) &&
    plan.evidence && COMMIT_SHA.test(plan.evidence.commitSha) &&
    DIGEST.test(plan.evidence.dependencyKey) && DIGEST.test(plan.evidence.configDigest), 'PREFLIGHT_NOT_READY');
  if (plan.planDigest !== expected || computeSessionPlanDigest(intent, plan.evidence) !== expected) {
    // Revalidation inside Start names what moved; the first check can only say the plan and the options disagree
    // (e.g. planning without --device and starting with it).
    const moved = previous ? ['commitSha', 'dependencyKey', 'configDigest', 'runnerSourceHash'].filter(key => plan.evidence[key] !== previous[key]) : [];
    throw new RunnerError('PREFLIGHT_STALE', { changed: moved.length ? moved : [previous ? 'sourceGraph' : 'plan'] });
  }
  return plan.evidence;
}

// The default is intentionally limited to contract-approved process-env inputs.
// A future materializer can replace this through explicit injection.
export async function materializeConfig({ manifest, intent, root, env, secretBridge,
  contractLoader, configurationResolver, signal, runProfile, expectedConfigDigest, expectedConfigParts }) {
  const contract = await contractLoader(manifest.id);
  const fields = requiredFields(contract, { ...intent, manifest });
  requireCondition(runProfile || fields.every(field => field.destination?.kind === 'process-env'), 'CONFIG_MATERIALIZER_UNAVAILABLE');
  const configuration = await configurationResolver({ manifest, contract, selection: intent, root, env, secretBridge });
  const values = Object.fromEntries(fields.filter(field => Object.hasOwn(configuration.values, field.key))
    .map(field => [field.key, configuration.values[field.key]]));
  const key = await getPlanDigestKey(root);
  if (runProfile) {
    // The project's scripts own their own materialization; they receive the values of the environment (a missing one is a plan warning).
    const configDigest = computeConfigDigest(contract, fields, values, runProfile, key);
    if (configDigest !== expectedConfigDigest) {
      throw new RunnerError('PREFLIGHT_STALE', { changed: changedConfigParts(expectedConfigParts, configDigestParts(contract, fields, values, runProfile, key)) });
    }
    signal?.throwIfAborted();
    return { configDigest, env: values, applied: Object.keys(values) };
  }
  const configDigest = computeConfigDigest(contract, fields, values, undefined, key);
  if (configDigest !== expectedConfigDigest) {
    throw new RunnerError('PREFLIGHT_STALE', { changed: changedConfigParts(expectedConfigParts, configDigestParts(contract, fields, values, undefined, key)) });
  }
  signal.throwIfAborted();
  return { configDigest, env: values };
}
