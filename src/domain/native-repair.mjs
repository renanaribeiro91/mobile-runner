// @ts-check
import { freeze } from './errors.mjs';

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
  signing: { repairCode: null, unrecoveredCode: 'NATIVE_SIGNING_FAILED', repairable: false },
  'derived-data-stale': { repairCode: 'NATIVE_REPAIR_DERIVED_DATA', unrecoveredCode: 'NATIVE_UNRECOVERED_DERIVED_DATA', repairable: true },
  'sdk-licenses': { repairCode: 'NATIVE_REPAIR_SDK_LICENSES', unrecoveredCode: 'NATIVE_UNRECOVERED_SDK_LICENSES', repairable: true },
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
