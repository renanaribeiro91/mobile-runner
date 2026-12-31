// @ts-check
import { freeze } from '../../../../shared/domain/errors/errors.mjs';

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
  interrupted: { repairCode: 'NATIVE_REPAIR_INTERRUPTED', unrecoveredCode: 'NATIVE_UNRECOVERED_INTERRUPTED', repairable: true },
  'web-assets-stale': { repairCode: 'NATIVE_REPAIR_CAP_COPY', unrecoveredCode: 'NATIVE_UNRECOVERED_CAP_COPY', repairable: true },
});
