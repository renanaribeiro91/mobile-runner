// @ts-check
import { RunnerError } from '../../domain/errors.mjs';

const textOf = error => `${error?.stderr ?? ''}\n${error?.stdout ?? ''}\n${error?.message ?? ''}`;

/**
 * Turns `adb install` output into a code the user can act on. Company-managed devices refuse in a few
 * distinct ways; anything else stays the generic APP_INSTALL_FAILED.
 */
export function androidInstallFailure(error, profile) {
  const text = textOf(error);
  const details = profile ? { profile: profile.kind } : {};
  if (/not (?:started|running)|is (?:locked|stopped)|Requested user \d+ is not/i.test(text)) return new RunnerError('ANDROID_PROFILE_NOT_RUNNING', details);
  if (/INSTALL_FAILED_VERIFICATION_FAILURE|INSTALL_FAILED_VERIFICATION_TIMEOUT|blocked by (?:Play Protect|the verifier)/i.test(text)) return new RunnerError('ANDROID_INSTALL_VERIFICATION', details);
  if (/INSTALL_FAILED_USER_RESTRICTED|INSTALL_FAILED_DEVICE_POLICY|INSTALL_PARSE_FAILED_NOT_ALLOWED|DISALLOW_(?:INSTALL|DEBUGGING)|not allowed to install|Install canceled by user|device policy|SecurityException/i.test(text)) return new RunnerError('ANDROID_INSTALL_RESTRICTED', details);
  if (/INSTALL_FAILED_UPDATE_INCOMPATIBLE|INSTALL_FAILED_SHARED_USER_INCOMPATIBLE/i.test(text)) return new RunnerError('ANDROID_INSTALL_SIGNATURE_MISMATCH');
  if (/INSTALL_FAILED_VERSION_DOWNGRADE/i.test(text)) return new RunnerError('ANDROID_INSTALL_DOWNGRADE');
  if (/INSTALL_FAILED_NO_MATCHING_ABIS/i.test(text)) return new RunnerError('ANDROID_INSTALL_NO_COMPATIBLE_ABI');
  if (/INSTALL_FAILED_INSUFFICIENT_STORAGE/i.test(text)) return new RunnerError('DEVICE_STORAGE_FULL');
  return new RunnerError('APP_INSTALL_FAILED');
}

/** The device is not there (`DEVICE_UNREACHABLE`) or something else holds it (`DEVICE_BUSY`), from what `xcodebuild`, `simctl` and `devicectl` print; nothing when the text says neither. */
export function deviceAvailability(error) {
  const text = textOf(error);
  if (/unable to find a device matching|no devices? (?:found|matching)|device not found|could not be found|is not connected/i.test(text)) return new RunnerError('DEVICE_UNREACHABLE');
  if (/device is busy|resource busy|already in use|in use by another/i.test(text)) return new RunnerError('DEVICE_BUSY');
  return undefined;
}

/**
 * Turns `devicectl` output into a code. The strings are the ones CoreDevice prints for each cause;
 * a device whose MDM blocks installs reports a restriction/profile error at install time.
 */
export function iosDeviceFailure(error, fallback) {
  const text = textOf(error);
  const present = deviceAvailability(error);
  if (present) return present;
  if (/developer mode|DeveloperModeDisabled/i.test(text)) return new RunnerError('IOS_DEVELOPER_MODE_OFF');
  if (/not (?:been )?trusted by the user|invalid code signature|inadequate entitlements|profile has not been explicitly trusted|untrusted developer/i.test(text)) return new RunnerError('IOS_DEVELOPER_APP_UNTRUSTED');
  if (/MCProfile|restriction|managed (?:device|by)|configuration profile|ApplicationInstallationRestricted|blocked by (?:a )?(?:profile|policy)|\bMDM\b/i.test(text)) return new RunnerError('IOS_INSTALL_BLOCKED_MDM');
  if (/\blocked\b|not,? or could not be,? unlocked|passcode/i.test(text)) return new RunnerError('IOS_DEVICE_LOCKED');
  if (/not paired|pairing|trust this computer|untrusted host|not trusted/i.test(text)) return new RunnerError('IOS_DEVICE_NOT_TRUSTED');
  return new RunnerError(fallback);
}
