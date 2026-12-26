import { planner } from '../../../shared/planner.mjs';
import { DIGEST } from '../../../../shared/domain/values/state/digests.constants.mjs';

/** The report of what a start would do, refused when the planner answers out of shape. */
export function createSessionPlanning(core) {
  async function planSessionIntent(intent, options = {}) {
    const report = await planner(intent, { secretBridge: core.window.secretBridge, ...options });
    if (!report || !['READY', 'BLOCKED', 'INCOMPLETE'].includes(report.status) ||
        !Array.isArray(report.items) || (report.status === 'READY'
          ? typeof report.planDigest !== 'string' || !DIGEST.test(report.planDigest)
          : report.planDigest !== null && (typeof report.planDigest !== 'string' || !DIGEST.test(report.planDigest)))) {
      throw Object.assign(new Error(), { code: 'RUNNER_IO_FAILURE' });
    }
    const commitSha = report.evidence?.commitSha;
    return { status: report.status, items: report.items, planDigest: report.planDigest, pipeline: report.pipeline ?? null, ...(report.running ? { running: report.running } : {}),
      ...(typeof commitSha === 'string' && /^[a-f0-9]{40}([a-f0-9]{24})?$/.test(commitSha) ? { commitSha } : {}) };
  }

  return planSessionIntent;
}
