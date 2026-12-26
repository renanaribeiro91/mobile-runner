import { createHash } from 'node:crypto';
import { whatOf } from '../../../toolchain/domain/check-copy.mjs';
import { computeSessionPlanDigest } from '../../domain/plan/plan-digest.mjs';
import { findIdenticalSession } from './identical-session.mjs';
import { shownVersionOf } from '../plan/code/revision-facts.mjs';
import { PROOFS } from './plan-session.constants.mjs';

function provenBy(evidence) {
  const proven = Object.fromEntries(PROOFS.filter(name => evidence[name]).map(name => [name, evidence[name]]));
  if (evidence.configDigest && evidence.configParts) proven.configParts = evidence.configParts;
  if (evidence.sourceGraph) Object.assign(proven, { sourceGraph: evidence.sourceGraph, runnerSourceHash: evidence.runnerSourceHash });
  return proven;
}

function fingerprintOf(items, evidence) {
  // The free space in the disk's message moves with every file written: the fingerprint names the diagnostic, not the figure.
  const stable = items.map(item => item.id === 'disk' ? { id: item.id, status: item.status, code: item.code } : item);
  const sorted = Object.fromEntries(Object.entries(evidence).sort(([a], [b]) => a.localeCompare(b)));
  return createHash('sha256').update(JSON.stringify({ evidence: sorted, items: stable })).digest('hex');
}

/** What the screens and the agent receive. Only a report whose every check is ok/warn and whose proofs exist may authorize Start. */
export async function planReport({ root, items, evidence, timings, npmHost, chosenDevice, deviceList, selection, sourceRoot, gitSource, repository }, input) {
  const preflightFingerprint = fingerprintOf(items, evidence), proven = provenBy(evidence);
  const ready = items.every(item => ['ok', 'warn'].includes(item.status)) && PROOFS.every(name => proven[name]);
  // Beside the branch; neither this nor the session already open is evidence, so they are not part of the digest.
  const shownVersion = await shownVersionOf(sourceRoot, gitSource, repository?.manifest?.packageRoot);
  // The screens and the agent open this session instead of starting a second one.
  const running = (await findIdenticalSession(root, input, { commitSha: evidence.commitSha, deviceList: async () => chosenDevice ? [chosenDevice] : deviceList(selection.platform) }).catch(() => null)) ?? null;
  return { status: ready ? 'READY' : items.some(item => item.status === 'blocked') ? 'BLOCKED' : 'INCOMPLETE',
    items: items.map(item => ({ ...item, what: whatOf(item.id, npmHost) })), planDigest: ready ? computeSessionPlanDigest(input, proven) : null,
    evidence: proven, ...shownVersion, running, pipeline: evidence.pipeline ?? null, preflightFingerprint, timings };
}
