// @ts-check
import { RunnerError } from '../../../../shared/domain/errors/errors.mjs';
import { toolFailure } from '../../../../shared/process/failures/tool-failure.mjs';

const textOf = error => `${error?.stderr ?? ''}\n${error?.stdout ?? ''}\n${error?.message ?? ''}`;

/** adb's own words for a device that left or is only now coming back. */
const ADB_LOST = /device '[^'\n]*' not found|device (?:offline|still (?:connecting|authorizing))|no devices\/emulators found|error: closed|protocol fault|connection reset/i;
export const adbLost = error => ADB_LOST.test(textOf(error));

/**
 * Turns `adb install` output into a code the user can act on. Company-managed devices refuse in a few
 * distinct ways; anything else stays the generic APP_INSTALL_FAILED.
 */
export function androidInstallFailure(error, profile) {
  const text = textOf(error);
  const details = profile ? { profile: profile.kind } : {};
  if (adbLost(error)) return new RunnerError('DEVICE_UNREACHABLE');
  if (/\bUser \d+ (?:is )?(?:not (?:started|running|unlocked)|locked|stopped)|Requested user \d+ is not (?:started|running)|user is not (?:started|running|unlocked)/i.test(text)) return new RunnerError('ANDROID_PROFILE_NOT_RUNNING', details);
  if (/INSTALL_FAILED_VERIFICATION_FAILURE|INSTALL_FAILED_VERIFICATION_TIMEOUT|blocked by (?:Play Protect|the verifier)/i.test(text)) return new RunnerError('ANDROID_INSTALL_VERIFICATION', details);
  if (/INSTALL_FAILED_USER_RESTRICTED|INSTALL_FAILED_DEVICE_POLICY|INSTALL_PARSE_FAILED_NOT_ALLOWED|DISALLOW_(?:INSTALL_APPS|INSTALL_UNKNOWN_SOURCES|DEBUGGING_FEATURES)|no_(?:install_apps|install_unknown_sources|debugging_features)|Shell does not have permission to access user|not allowed to install/i.test(text)) return new RunnerError('ANDROID_INSTALL_RESTRICTED', details);
  if (/INSTALL_FAILED_UPDATE_INCOMPATIBLE|INSTALL_FAILED_SHARED_USER_INCOMPATIBLE/i.test(text)) return new RunnerError('ANDROID_INSTALL_SIGNATURE_MISMATCH');
  if (/INSTALL_FAILED_VERSION_DOWNGRADE/i.test(text)) return new RunnerError('ANDROID_INSTALL_DOWNGRADE');
  if (/INSTALL_FAILED_NO_MATCHING_ABIS/i.test(text)) return new RunnerError('ANDROID_INSTALL_NO_COMPATIBLE_ABI');
  if (/INSTALL_FAILED_INSUFFICIENT_STORAGE/i.test(text)) return new RunnerError('DEVICE_STORAGE_FULL');
  return toolFailure('APP_INSTALL_FAILED', error, 'Instalar o app');
}

/** The work profile refuses `install --user <id>` from the shell while the same app goes in for the owner: it is then added to the profile with `install-existing`. */
export const androidProfileInstallRefused = error => androidInstallFailure(error, { kind: 'work' }).code === 'ANDROID_INSTALL_RESTRICTED';

/** The device is not there (`DEVICE_UNREACHABLE`) or something else holds it (`DEVICE_BUSY`), from what `xcodebuild`, `simctl` and `devicectl` print; nothing when the text says neither. */
export function deviceAvailability(error) {
  const text = textOf(error);
  if (/unable to find a device matching|no devices? (?:found|matching)|(?:device|destination|udid)\b[^\n]*(?:not found|could not be found)|invalid device|is not connected/i.test(text)) return new RunnerError('DEVICE_UNREACHABLE');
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
  if (/no space left|not enough (?:free )?(?:disk )?space|insufficient (?:disk )?(?:space|storage)|NSPOSIXErrorDomain[^\n]*error 28|DiskFull|out of (?:disk )?space/i.test(text)) return new RunnerError('DEVICE_STORAGE_FULL');
  if (/provisioning profile[^\n]*(?:does not|doesn't|did not) (?:include|contain)|(?:device|UDID)[^\n]*(?:not (?:included|registered)|is not in)[^\n]*profile|0xe8008012/i.test(text)) return new RunnerError('IOS_PROFILE_DEVICE_MISSING');
  if (/0xe8008015|ApplicationVerificationFailed|MismatchedApplicationIdentifier/i.test(text)) return new RunnerError('IOS_INSTALL_SIGNATURE_REFUSED');
  if (/not (?:been )?trusted by the user|invalid code signature|inadequate entitlements|profile has not been explicitly trusted|untrusted developer/i.test(text)) return new RunnerError('IOS_DEVELOPER_APP_UNTRUSTED');
  if (/MCProfile|(?:blocked|prevented|prohibited|not allowed) by[^\n]*restriction|restriction[^\n]*(?:prevent|block|prohibit)|managed device|configuration profile[^\n]*(?:prevent|block|restrict|prohibit)|ApplicationInstallationRestricted|blocked by (?:a )?(?:profile|policy)|\bMDM\b/i.test(text)) return new RunnerError('IOS_INSTALL_BLOCKED_MDM');
  if (/\blocked\b|not,? or could not be,? unlocked|passcode/i.test(text)) return new RunnerError('IOS_DEVICE_LOCKED');
  if (/not paired|pairing|trust this computer|untrusted host|not trusted/i.test(text)) return new RunnerError('IOS_DEVICE_NOT_TRUSTED');
  if (/tunnel|connection (?:was )?(?:lost|reset|interrupted|closed|timed out)|network (?:connection )?(?:was )?(?:lost|unreachable)|timed out|ECONNRESET|broken pipe|host is down|CoreDeviceError error 4000/i.test(text)) return new RunnerError('IOS_CONNECTION_LOST');
  return new RunnerError(fallback);
}

/** The system service that runs the test agent died or was cut (Mach -308 "server died", testmanagerd, coredeviced): it comes back on its own, so one new try is worth it; a locked or untrusted phone is another cause and is not this. */
export function iosServiceInterrupted(text) {
  if (/developer mode|\blocked\b|passcode|not (?:been )?(?:\w+ )?trusted|untrusted|code ?sign|signing|provisioning|certificate|entitlement/i.test(text)) return false;
  return /Mach error -308|\bserver died\b|Failed to install or launch the test runner|(?:testmanagerd|coredeviced)[^\n]*(?:interrupt|invalidat|died|crash|exit)/i.test(text);
}
