// @ts-check
import { freeze } from '../../../shared/domain/errors/errors.mjs';

/**
 * Recoverable native toolchain states. `repairable: false` causes are reported with an exact user action;
 * the others get one automatic repair attempt, then fail with their `unrecoveredCode`.
 */
export const NATIVE_CAUSES = freeze({
  'pods-out-of-sync': { repairCode: 'NATIVE_REPAIR_PODS', unrecoveredCode: 'NATIVE_UNRECOVERED_PODS', repairable: true },
  'pods-specs-outdated': { repairCode: 'NATIVE_REPAIR_PODS_REPO', unrecoveredCode: 'NATIVE_UNRECOVERED_PODS_REPO', repairable: true },
  'pods-incomplete': { repairCode: 'NATIVE_REPAIR_PODS_INCOMPLETE', unrecoveredCode: 'NATIVE_UNRECOVERED_PODS_INCOMPLETE', repairable: true },
  'pods-download': { repairCode: 'NATIVE_REPAIR_PODS_DOWNLOAD', unrecoveredCode: 'NATIVE_UNRECOVERED_PODS_DOWNLOAD', repairable: true },
  'xcode-first-launch': { repairCode: null, unrecoveredCode: 'NATIVE_XCODE_FIRST_LAUNCH', repairable: false },
  'signing-team': { repairCode: null, unrecoveredCode: 'NATIVE_SIGNING_NO_TEAM', repairable: false },
  'signing-app-id': { repairCode: null, unrecoveredCode: 'NATIVE_SIGNING_APP_ID', repairable: false },
  'keystore': { repairCode: null, unrecoveredCode: 'NATIVE_KEYSTORE_FAILED', repairable: false },
  signing: { repairCode: null, unrecoveredCode: 'NATIVE_SIGNING_FAILED', repairable: false },
  'derived-data-stale': { repairCode: 'NATIVE_REPAIR_DERIVED_DATA', unrecoveredCode: 'NATIVE_UNRECOVERED_DERIVED_DATA', repairable: true },
  'sdk-licenses': { repairCode: 'NATIVE_REPAIR_SDK_LICENSES', unrecoveredCode: 'NATIVE_UNRECOVERED_SDK_LICENSES', repairable: true },
  'sdk-location': { repairCode: null, unrecoveredCode: 'NATIVE_SDK_MISSING', repairable: false },
  'sdk-packages': { repairCode: 'NATIVE_REPAIR_SDK_PACKAGES', unrecoveredCode: 'NATIVE_UNRECOVERED_SDK_PACKAGES', repairable: true },
  'jdk-incompatible': { repairCode: 'NATIVE_REPAIR_JDK', unrecoveredCode: 'NATIVE_UNRECOVERED_JDK', repairable: true },
  'gradle-cache-corrupt': { repairCode: 'NATIVE_REPAIR_GRADLE', unrecoveredCode: 'NATIVE_UNRECOVERED_GRADLE', repairable: true },
  'web-assets-stale': { repairCode: 'NATIVE_REPAIR_CAP_COPY', unrecoveredCode: 'NATIVE_UNRECOVERED_CAP_COPY', repairable: true },
});

/** Bounded retry: each cause gets one repair attempt per build, or its own `attempts` when the cause is a flaky network step. */
export function createRepairPolicy() {
  const attempted = new Map();
  return {
    shouldRepair(cause) {
      const used = attempted.get(cause) ?? 0;
      if (!NATIVE_CAUSES[cause]?.repairable || used >= (NATIVE_CAUSES[cause].attempts ?? 1)) return false;
      attempted.set(cause, used + 1);
      return true;
    },
  };
}

/** Final failure code for a step: the cause's own code when known, otherwise the generic build failure. */
export const nativeFailureCode = cause => NATIVE_CAUSES[cause]?.unrecoveredCode ?? 'NATIVE_BUILD_FAILED';

const oneLine = text => text.replace(/\s+/g, ' ').trim().slice(0, 200);

/**
 * The cause a build tool itself gave for a failure it could not repair, in one short line: Gradle's own "What went wrong" (its first "> " reason, or
 * the headline when it has none), xcodebuild's first "error:" line. Undefined for any other step: the log keeps the rest.
 * @param {string} output @param {{ gradle?: boolean, xcode?: boolean }} [step]
 */
export function buildFailureCause(output, step = {}) {
  if (typeof output !== 'string') return undefined;
  if (step.gradle) {
    const block = /\* What went wrong:\r?\n([\s\S]*?)(?:\r?\n\r?\n|\r?\n\* |$)/.exec(output)?.[1];
    const lines = (block ?? '').split(/\r?\n/).map(line => line.trim()).filter(Boolean);
    const reason = lines.find(line => line.startsWith('>'))?.replace(/^>\s*/, '') ?? lines[0];
    if (reason) return oneLine(reason);
    const compiler = /^(?:e: (?:\S+: )?(.+)|.*?\berror: (.+))$/m.exec(output);
    return compiler ? oneLine(compiler[1] ?? compiler[2]) : undefined;
  }
  if (step.xcode) {
    const found = /(?:^|: )error: (.+)$/m.exec(output);
    return found ? oneLine(found[1]) : undefined;
  }
  return undefined;
}
