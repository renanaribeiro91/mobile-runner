import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { runIdle } from '../../../../../shared/process/execution/run-idle.mjs';
import { androidTool } from '../../../../toolchain/infrastructure/android/android-sdk.mjs';
import { checkedApp, deviceId, run } from '../../connection/device-command.mjs';
import { androidInstallFailure } from '../../connection/device-failures.mjs';
import { chooseAndroidUser, parseAndroidUsers } from './android-profiles.mjs';
import { adbPhones, onDevice } from '../adb/adb-address.mjs';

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

const STORE_INSTALLERS = /installerPackageName=(?:com\.android\.vending|com\.sec\.android\.app\.samsungapps|com\.huawei\.appmarket|com\.amazon\.venezia)\b/;

/**
 * Every install starts clean: the app already on the device with this exact id is uninstalled first, so no old data or cache survives. Another environment's app has another
 * id and is never touched. An app from a store or a build that is not a development build holds the person's real data: it is only removed when `confirm` says the person
 * allowed it; otherwise it stays, the install goes over it, and `kept` says why. Returns `{ reinstalled, kept }`.
 */
export async function removeDebugInstall(adb, device, appId, profile, { exec = run, confirm } = {}) {
  const user = profile ? ['--user', String(profile.id)] : [];
  const present = await exec(adb, [...onDevice(device), 'shell', 'pm', 'path', ...user, appId], 15000).then(out => /package:/.test(out), () => false);
  if (!present) return { reinstalled: false };
  const dump = await exec(adb, [...onDevice(device), 'shell', 'dumpsys', 'package', appId], 20000).catch(() => '');
  const kept = STORE_INSTALLERS.test(dump) ? 'store' : /(?:pkgFlags|flags)=\[[^\]]*\bDEBUGGABLE\b/.test(dump) ? undefined : 'release';
  if (kept && !(await confirm?.({ appId, device, source: kept }))) return { reinstalled: false, kept };
  await (profile ? exec(adb, [...onDevice(device), 'shell', 'pm', 'uninstall', '--user', String(profile.id), appId], 60000) : exec(adb, [...onDevice(device), 'uninstall', appId], 60000)).catch(() => {});
  return { reinstalled: true };
}

const ADB_INSTALL_IDLE_MS = 120000;

/** `adb install` that ends on silence: a stalled transfer is cut and tried once more (by cable when the phone is also plugged in), then reported as stalled. */
export async function adbInstall(adb, device, args, { signal, idleMs = ADB_INSTALL_IDLE_MS, exec = runIdle, look = adbPhones } = {}) {
  for (let attempt = 0; ; attempt++) {
    try { return await exec(adb, [...onDevice(device), 'install', ...args], { idleMs, signal }); }
    catch (error) {
      if (!error?.idle) throw error;
      if (attempt >= 1 || signal?.aborted) throw new RunnerError('ANDROID_INSTALL_STALLED');
      await look(adb).catch(() => {});
    }
  }
}

/** Installs through the owner and then adds the app to the work profile: a managed profile often refuses `install --user` from the shell but accepts `install-existing`. */
export async function installInProfile(adb, device, profile, appId, artifact, { signal, exec = run, install = adbInstall } = {}) {
  await install(adb, device, ['-r', '-t', '-d', artifact], { signal }).catch(error => { throw error instanceof RunnerError ? error : androidInstallFailure(error, profile); });
  const added = await exec(adb, [...onDevice(device), 'shell', 'pm', 'install-existing', '--user', String(profile.id), appId], 60000).catch(error => { throw androidInstallFailure(error, profile); });
  if (!/installed for user/i.test(added)) throw androidInstallFailure({ stderr: added }, profile);
}

/** The `lastUpdateTime` line of `dumpsys package`: when Android last installed or updated the app. */
export const updateStamp = dump => dump.match(/^\s*lastUpdateTime=(.+)$/m)?.[1]?.trim();

/**
 * What the device says about when the app was last installed or updated, to tell the Runner's own install from a later one by anyone else.
 * Android answers with `lastUpdateTime`; the Simulator and the iPhone keep no such record the Runner can rely on, so they answer nothing and the app is installed again.
 */
export async function installStamp(platform, device, appId) {
  try {
    checkedApp(device, appId);
    if (platform !== 'android') return undefined;
    return updateStamp(await run(await androidTool('adb'), [...onDevice(device), 'shell', 'dumpsys', 'package', appId], 20000));
  } catch { return undefined; }
}
