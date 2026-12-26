import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { run } from '../../connection/command/device-command.mjs';
import { deviceId } from '../../connection/command/device-command.constants.mjs';
import { chooseAndroidUser, parseAndroidUsers } from './android-profiles.mjs';
import { onDevice } from '../adb/adb-address.mjs';

/**
 * Android user the app goes to: the personal profile, unless `choice` says otherwise.
 * Returns null when the device cannot list users (no multi-user support) and nothing was asked for.
 */
export async function androidProfile(device, choice, adb) {
  requireCondition(deviceId.test(device), 'COMMAND_INVALID');
  adb ??= await androidTool('adb');
  const listing = await run(adb, [...onDevice(device), 'shell', 'pm', 'list', 'users'], 10000).catch(() => '');
  const users = parseAndroidUsers(listing);
  if (!users.length) {
    if (choice === undefined) return null;
    throw new RunnerError('ANDROID_PROFILE_NOT_FOUND', { profile: 'user' });
  }
  return chooseAndroidUser(users, choice);
}

/** Launcher component of the app inside one Android user; `am start -p` does not resolve it. */
export async function androidLauncher(adb, device, userId, appId) {
  const out = await run(adb, [...onDevice(device), 'shell', 'cmd', 'package', 'resolve-activity', '--brief', '--user', String(userId),
    '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', appId], 10000).catch(() => '');
  const found = out.trim().split(/\r?\n/).pop()?.match(/^[\w.$]+\/[\w.$]+$/)?.[0];
  if (found) return found;
  // A managed profile can refuse the cross-user query from the shell: the package's own table names its launcher.
  const dump = await run(adb, [...onDevice(device), 'shell', 'dumpsys', 'package', appId], 15000).catch(() => '');
  return dump.match(/android\.intent\.action\.MAIN:\s+\w+ ([\w.$]+\/[\w.$]+) filter/)?.[1];
}

export async function appPid(adb, device, appId, exec = run) {
  for (let attempt = 0; ; attempt++) {
    try { return (await exec(adb, [...onDevice(device), 'shell', 'pidof', appId], 15000)).trim(); }
    catch (error) { if (error.code === 1 || attempt >= 2) return ''; }
  }
}

/** Android says the lock screen is up only when it is: no such line means unlocked, never a false "locked". */
export async function androidLocked(adb, device, exec = run) {
  const out = await exec(adb, [...onDevice(device), 'shell', 'dumpsys', 'window'], 15000).catch(() => '');
  return /\b(?:mShowingLockscreen|mDreamingLockscreen|isKeyguardShowing|isStatusBarKeyguard)=true\b/.test(out);
}
