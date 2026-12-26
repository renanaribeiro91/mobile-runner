import { readFile, readdir } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { once } from '../../../../shared/domain/values/state/once.mjs';
import { toolFailure } from '../../../../shared/process/failures/tool-failure.mjs';
import { androidTool } from '../../../toolchain/infrastructure/android/android-sdk.mjs';
import { androidLauncher, androidLocked, androidProfile, appPid } from '../android/app/android-app.mjs';
import { androidCrashCause } from '../android/adb/android.mjs';
import { installApp } from './app-install.mjs';
import { checkedApp, run } from '../connection/command/device-command.mjs';
import { adbLost } from '../connection/failures/device-failures.mjs';
import { retryWhileLocked, waitWhileLocked } from '../connection/lock/device-lock.mjs';
import { coreDeviceId, isPhysicalIos, physicalAppProcess } from '../ios/device/devicectl/physical-iphone.mjs';
import { devicectl, xcrun } from '../ios/device/devicectl/devicectl.mjs';
import { physicalAppStatus } from '../ios/device/app/iphone-app.mjs';
import { simulatorAppRunning, simulatorBooted } from '../ios/simulator/simulator.mjs';
import { adbPhones, onDevice, reconnectWireless } from '../android/adb/adb-address.mjs';
import { SETTLE_MS, ANDROID_START_TRIES } from './app-launch.constants.mjs';

/** Why the app just closed, as the platform recorded it; undefined when nothing was recorded (an iPhone keeps its crash reports on the device). */
export async function crashCause(platform, device, appId, { since = Date.now() - 120000, reports = path.join(homedir(), 'Library/Logs/DiagnosticReports') } = {}) {
  try {
    if (platform === 'android') return androidCrashCause(await run(await androidTool('adb'), [...onDevice(device), 'logcat', '-b', 'crash', '-d', '-t', '400'], 10000), appId);
    if (isPhysicalIos(device)) return undefined;
    const recent = [];
    for (const name of (await readdir(reports)).filter(name => name.endsWith('.ips'))) {
      const [header, ...body] = (await readFile(path.join(reports, name), 'utf8')).split('\n');
      if (JSON.parse(header).bundleID !== appId) continue;
      const report = JSON.parse(body.join('\n'));
      const at = Date.parse(String(report.captureTime ?? '').replace(' ', 'T').replace(/ ([+-]\d{2})(\d{2})$/, '$1:$2'));
      if (at >= since) recent.push({ at, report });
    }
    const report = recent.sort((a, b) => b.at - a.at)[0]?.report;
    if (!report) return undefined;
    const said = Object.values(report.asi ?? {}).flat().filter(line => typeof line === 'string');
    return (said.join(' ') || [report.exception?.type, report.exception?.signal, report.termination?.indicator].filter(Boolean).join(' ')).slice(0, 200) || undefined;
  } catch { return undefined; }
}

const crashed = async (platform, device, appId) => new RunnerError('APP_CRASHED', { cause: await crashCause(platform, device, appId) });

const openFailure = error => { throw adbLost(error) ? new RunnerError('DEVICE_UNREACHABLE') : toolFailure('APP_LAUNCH_FAILED', error, 'Abrir o app'); };
const firstPid = text => text.split(/\s+/)[0];

async function startAndroid(adb, device, appId, profile) {
  if (!profile) return run(adb, [...onDevice(device), 'shell', 'monkey', '-p', appId, '-c', 'android.intent.category.LAUNCHER', '1']).catch(openFailure);
  const component = await androidLauncher(adb, device, profile.id, appId);
  requireCondition(component, 'APP_LAUNCH_FAILED', { cause: `${appId} não tem tela inicial no perfil ${profile.label ?? profile.id} do aparelho` });
  const started = await run(adb, [...onDevice(device), 'shell', 'am', 'start', '--user', String(profile.id), '-n', component]).catch(openFailure);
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

/** Whether the app runs: `true` or `false` when detected, `undefined` when the device could not be asked (an iPhone whose devicectl failed), which never counts as "closed". */
export async function stillRunning(platform, device, appId, ctl = devicectl) {
  if (platform === 'android') return /^\d+/.test(await appPid(await androidTool('adb'), device, appId));
  if (isPhysicalIos(device)) return physicalAppProcess(device, appId, ctl).then(Boolean, () => undefined);
  const listing = await run(await xcrun(), ['simctl', 'spawn', device, 'launchctl', 'list'], 10000).catch(() => '');
  return simulatorAppRunning(listing, appId);
}

/**
 * What the device says about the app right now, with the same rule on every platform: 'DEVICE_LOST' when the device is not reachable (adb does not list it as ready,
 * the Simulator is not booted, the iPhone is not listed or devicectl calls it unavailable), else 'OPEN' or 'CLOSED' from `stillRunning`.
 * `undefined` when the device or its tools could not be asked, which is never a change.
 * @param {'android' | 'ios'} platform
 */
export async function appStatus(platform, device, appId, { ctl = devicectl, read = run, running = stillRunning } = {}) {
  let reachable;
  if (platform === 'android') {
    const adb = await androidTool('adb');
    const phones = await adbPhones(adb, read).catch(() => null);
    if (phones === null) return undefined;
    reachable = phones.some(item => item.id === device && item.state === 'device') || await reconnectWireless(adb, device, read);
  } else if (isPhysicalIos(device)) {
    return physicalAppStatus(device, appId, ctl);
  } else {
    reachable = await simulatorBooted(device, { read });
    if (reachable === undefined) return undefined;
  }
  if (!reachable) return 'DEVICE_LOST';
  const open = await running(platform, device, appId, ctl);
  return open === undefined ? undefined : open ? 'OPEN' : 'CLOSED';
}

export async function terminateApp(platform, device, appId) {
  if (platform === 'android') await run(await androidTool('adb'), [...onDevice(device), 'shell', 'am', 'force-stop', appId]).catch(() => {});
  else if (isPhysicalIos(device)) {
    const running = await physicalAppProcess(device, appId).catch(() => undefined);
    if (running) await devicectl(['device', 'process', 'terminate', '--device', coreDeviceId(device), '--pid', String(running.processIdentifier)]).catch(() => {});
  }
  else await run(await xcrun(), ['simctl', 'terminate', device, appId]).catch(() => {});
}
