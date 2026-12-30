import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { once } from '../../../../shared/domain/values/state/once.mjs';
import { toolFailure } from '../../../../shared/process/failures/tool-failure.mjs';
import { androidTool } from '../../../toolchain/infrastructure/android/android-sdk.mjs';
import { androidLauncher, androidLocked, androidProfile, appPid } from '../android/app/android-app.mjs';
import { installApp } from './app-install.mjs';
import { checkedApp, run } from '../connection/command/device-command.mjs';
import { adbLost } from '../connection/failures/device-failures.mjs';
import { retryWhileLocked, waitWhileLocked } from '../connection/lock/device-lock.mjs';
import { coreDeviceId, isPhysicalIos, physicalAppProcess } from '../ios/device/devicectl/physical-iphone.mjs';
import { devicectl, xcrun } from '../ios/device/devicectl/devicectl.mjs';
import { onDevice } from '../android/adb/adb-address.mjs';
import { SETTLE_MS, ANDROID_START_TRIES, FROM_ICON } from './app-launch.constants.mjs';
import { crashed } from './crash-cause.mjs';
import { stillRunning } from './app-status.mjs';

const openFailure = error => { throw adbLost(error) ? new RunnerError('DEVICE_UNREACHABLE') : toolFailure('APP_LAUNCH_FAILED', error, 'Abrir o app'); };
const firstPid = text => text.split(/\s+/)[0];

async function startAndroid(adb, device, appId, profile) {
  if (!profile) return run(adb, [...onDevice(device), 'shell', 'monkey', '-p', appId, '-c', 'android.intent.category.LAUNCHER', '1']).catch(openFailure);
  const component = await androidLauncher(adb, device, profile.id, appId);
  requireCondition(component, 'APP_LAUNCH_FAILED', { cause: `${appId} não tem tela inicial no perfil ${profile.label ?? profile.id} do aparelho` });
  const started = await run(adb, [...onDevice(device), 'shell', 'am', 'start', '--user', String(profile.id), ...FROM_ICON, '-n', component]).catch(openFailure);
  if (/Error/.test(started)) openFailure({ stdout: started });
}

async function launchAndroid(device, appId, { signal, androidUser, onLocked }) {
  const adb = await androidTool('adb');
  const profile = await androidProfile(device, androidUser, adb);
  await run(adb, [...onDevice(device), 'shell', 'am', 'force-stop', ...(profile ? ['--user', String(profile.id)] : []), appId]).catch(() => {});
  // An app opened behind the lock screen looks started but nobody sees it: wait for the unlock first.
  // A lock without PIN (an emulator that just booted) is dismissed by the Runner; only a real lock needs the person.
  if (await androidLocked(adb, device)) await run(adb, [...onDevice(device), 'shell', 'wm', 'dismiss-keyguard']).then(() => delay(1000, undefined, { signal })).catch(() => {});
  await waitWhileLocked(() => androidLocked(adb, device), { signal, onLocked });
  await startAndroid(adb, device, appId, profile);
  for (let i = 0; i < ANDROID_START_TRIES; i++) {
    signal?.throwIfAborted();
    const pid = await appPid(adb, device, appId);
    if (/^\d+/.test(pid)) {
      await delay(SETTLE_MS, undefined, { signal });
      if (!(await appPid(adb, device, appId)).split(/\s+/).includes(firstPid(pid))) throw await crashed('android', device, appId);
      return { pid: Number(firstPid(pid)), ...(profile?.hasWork ? { profile: profile.label } : {}) };
    }
    await delay(1000);
  }
  throw new RunnerError('APP_LAUNCH_FAILED');
}

async function startPhysicalIos(device, appId, { signal, onLocked }) {
  const launched = await retryWhileLocked(() => devicectl(['device', 'process', 'launch', '--device', coreDeviceId(device), '--terminate-existing', appId], 60000), 'APP_LAUNCH_FAILED', { signal, onLocked });
  return launched.process?.processIdentifier;
}

async function startSimulator(device, appId) {
  const tool = await xcrun();
  await run(tool, ['simctl', 'terminate', device, appId]).catch(() => {});
  const out = await run(tool, ['simctl', 'launch', device, appId], 60000).catch(openFailure);
  return Number(out.match(/:\s*(\d+)\s*$/m)?.[1]);
}

/** Opens an installed app and proves its process exists; returns the observed pid. */
export async function launchApp(platform, device, appId, { signal, androidUser, onLocked } = {}) {
  checkedApp(device, appId);
  if (platform === 'android') return launchAndroid(device, appId, { signal, androidUser, onLocked });
  const pid = isPhysicalIos(device) ? await startPhysicalIos(device, appId, { signal, onLocked }) : await startSimulator(device, appId);
  requireCondition(pid > 0, 'APP_LAUNCH_FAILED');
  await delay(SETTLE_MS, undefined, { signal });
  if ((await stillRunning(platform, device, appId)) === false) throw await crashed(platform, device, appId);
  return { pid };
}

/** Installs, opens and proves the process exists; the lock is told once per call. */
export async function installAndLaunch(platform, device, artifact, appId, { signal, androidUser, onLocked: notify, onProgress, confirm } = {}) {
  const onLocked = once(notify);
  const installed = await installApp(platform, device, artifact, appId, { signal, androidUser, onLocked, onProgress, confirm });
  return { ...await launchApp(platform, device, appId, { signal, androidUser, onLocked }), ...(installed?.reinstalled ? { reinstalled: true } : {}), ...(installed?.kept ? { kept: installed.kept } : {}) };
}

export async function terminateApp(platform, device, appId) {
  if (platform === 'android') await run(await androidTool('adb'), [...onDevice(device), 'shell', 'am', 'force-stop', appId]).catch(() => {});
  else if (isPhysicalIos(device)) {
    const running = await physicalAppProcess(device, appId).catch(() => undefined);
    if (running) await devicectl(['device', 'process', 'terminate', '--device', coreDeviceId(device), '--pid', String(running.processIdentifier)]).catch(() => {});
  }
  else await run(await xcrun(), ['simctl', 'terminate', device, appId]).catch(() => {});
}
