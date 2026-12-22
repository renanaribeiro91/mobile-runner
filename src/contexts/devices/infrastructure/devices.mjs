import { execFile, spawn } from '../../../shared/process/child.mjs';
import { toolFailure } from '../../../shared/process/tool-failure.mjs';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { homedir, tmpdir } from 'node:os';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { promisify } from 'node:util';
import { RunnerError, requireCondition } from '../../../shared/domain/errors.mjs';
import { isCreatedAvd, isCreatedSimulator } from '../domain/virtual-devices.mjs';
import { resolveBinary } from '../../../shared/process/resolve-binary.mjs';
import { managedAndroidSdk } from '../../toolchain/infrastructure/toolchains.mjs';
import { once } from '../../../shared/domain/once.mjs';
import { androidCrashCause, parseAdbDevices } from './android/android.mjs';
import { androidProfiles, chooseAndroidUser, parseAndroidUsers } from './android/android-profiles.mjs';
import { localHostnameOf, tunnelAddressOf } from './device-network.mjs';
import { androidInstallFailure, androidProfileInstallRefused, iosDeviceFailure } from './device-failures.mjs';
import { createIdleDeadline, LONG_OPERATION_CEILING_MS } from '../../../shared/process/idle-deadline.mjs';
import { runIdle } from '../../../shared/process/run-idle.mjs';
import { killTree } from '../../../shared/process/kill-tree.mjs';
import { childRegistry } from '../../../shared/process/child-registry.mjs';

const exec = promisify(execFile);
const run = async (file, args, timeout = 30000) => (await exec(file, args, { timeout, maxBuffer: 8 * 1024 * 1024 })).stdout;
const deviceId = /^[A-Za-z0-9._:-]{1,128}$/;
const appIdPattern = /^[A-Za-z][A-Za-z0-9_]*(\.[A-Za-z0-9_]+)+$/;

const PHYSICAL_IOS_PREFIX = 'iphone:';
/** Physical iPhones are told apart from Simulators by id, because both use UUIDs. */
export const isPhysicalIos = id => typeof id === 'string' && id.startsWith(PHYSICAL_IOS_PREFIX);
export const coreDeviceId = id => id.slice(PHYSICAL_IOS_PREFIX.length);

// devicectl's only supported machine-readable output is a JSON file.
export async function devicectl(args, timeout = 30000, { idleMs, signal, onOutput, quiet = true } = {}) {
  const directory = await mkdtemp(path.join(tmpdir(), 'mr-devicectl-'));
  try {
    const output = path.join(directory, 'result.json');
    const argv = ['devicectl', ...args, ...(quiet ? ['--quiet'] : []), '--json-output', output];
    await (idleMs ? runIdle(await xcrun(), argv, { idleMs, signal, onOutput }) : run(await xcrun(), argv, timeout)).catch(async error => {
      // CoreDevice writes the causal error to the JSON file too; classify from both.
      error.stdout = `${error.stdout ?? ''}${await readFile(output, 'utf8').catch(() => '')}`;
      throw error;
    });
    return JSON.parse(await readFile(output, 'utf8')).result;
  } finally { await rm(directory, { recursive: true, force: true }); }
}

/** Whether a paired iPhone can be reached now: CoreDevice names a transport (cable or Wi-Fi) only while the phone answers, and calls an idle tunnel `disconnected` and an unreachable phone `unavailable`. */
export const iphoneReachable = (/** @type {any} */ device) => Boolean(device.connectionProperties?.transportType) && device.connectionProperties?.tunnelState !== 'unavailable';

/** How a paired iPhone reaches this Mac now, as devicectl reports it; kept apart from the name, which a session keeps after the cable is plugged or pulled. */
const IPHONE_CONNECTION = { wired: 'usb', localNetwork: 'wifi' };

/** The paired iPhones, `ATTACHED` while one can be reached (cable or Wi-Fi, even with the tunnel idle), `UNAVAILABLE` when devicectl calls it unreachable and `DISCONNECTED` when no transport is named. A listing that fails is "no iPhone" for the picker, but with `strict` (an iPhone was asked for) it is its own cause: the one devicectl printed, or that the listing failed. */
export async function physicalIosTargets({ strict = false, ctl = devicectl } = {}) {
  const { devices = [] } = (await ctl(['list', 'devices']).catch(error => {
    if (!strict) return null;
    throw error instanceof RunnerError ? error : iosDeviceFailure(error, 'IOS_DEVICES_UNREADABLE');
  })) ?? {};
  return devices.filter(device => device.hardwareProperties?.platform === 'iOS' && device.hardwareProperties?.reality === 'physical' &&
    device.connectionProperties?.pairingState === 'paired' && deviceId.test(device.identifier))
    .map(device => ({ id: PHYSICAL_IOS_PREFIX + device.identifier, name: device.deviceProperties.name, ...(IPHONE_CONNECTION[device.connectionProperties.transportType] ? { connection: IPHONE_CONNECTION[device.connectionProperties.transportType] } : {}),
      state: iphoneReachable(device) ? 'ATTACHED' : device.connectionProperties.tunnelState === 'unavailable' ? 'UNAVAILABLE' : 'DISCONNECTED', physical: true }));
}

/** The hardware UDID of a physical iPhone, which usbmuxd knows it by (CoreDevice names it with its own identifier). */
export async function physicalUdid(device) {
  const { devices = [] } = (await devicectl(['list', 'devices']).catch(() => null)) ?? {};
  return devices.find(item => item.identifier === coreDeviceId(device))?.hardwareProperties?.udid;
}

/** The hardware UDID and CPU architecture of a physical iPhone (the build of its agent is cached by both). */
export async function physicalHardware(device) {
  const { devices = [] } = await devicectl(['list', 'devices']);
  const found = devices.find(item => item.identifier === coreDeviceId(device))?.hardwareProperties;
  requireCondition(found, 'DEVICE_UNREACHABLE');
  if (!found.udid) throw new RunnerError('IOS_DEVICE_NOT_TRUSTED');
  const entry = devices.find(item => item.identifier === coreDeviceId(device));
  return { udid: found.udid, arch: String(found.cpuType?.name ?? 'arm64'), hostname: localHostnameOf(entry), tunnel: tunnelAddressOf(entry) };
}

async function physicalAppProcess(device, appId, ctl = devicectl) {
  const id = coreDeviceId(device);
  const { apps = [] } = await ctl(['device', 'info', 'apps', '--device', id, '--bundle-id', appId]);
  const { runningProcesses = [] } = await ctl(['device', 'info', 'processes', '--device', id]);
  return apps[0]?.url ? runningProcesses.find(process => process.executable?.startsWith(apps[0].url)) : undefined;
}

export async function hostAvdArchitecture({ platform = process.platform, arch = process.arch, ask = async (/** @type {string[]} */ args) => run(await resolveBinary('sysctl'), args) } = {}) {
  if (platform !== 'darwin') return arch;
  // Node may run through Rosetta while the Android emulator runs on Apple Silicon.
  const hardware = await ask(['-n', 'hw.optional.arm64']).then(text => text.trim(), () => null);
  if (hardware === '1') return 'arm64';
  if (hardware === '0') return 'x64';
  // sysctl did not answer (Intel Macs before this key existed answer with an error): the chip's own name says it, and only then the architecture Node runs as.
  const chip = await ask(['-n', 'machdep.cpu.brand_string']).then(text => text.trim(), () => '');
  return chip ? (/^Apple\b/.test(chip) ? 'arm64' : 'x64') : arch;
}

const defaultAvdHome = () => process.env.ANDROID_AVD_HOME ?? path.join(process.env.ANDROID_USER_HOME ?? path.join(homedir(), '.android'), 'avd');

/** The SDK that holds the system image of an AVD: the person's own one, or the one the Runner installed the emulator into. */
export async function avdImageSdk(name, sdks, avdHome = defaultAvdHome()) {
  const pointer = await readFile(path.join(avdHome, `${name}.ini`), 'utf8').catch(() => '');
  const avdPath = pointer.match(/^path=(.+)$/m)?.[1] ?? path.join(avdHome, `${name}.avd`);
  const config = await readFile(path.join(avdPath, 'config.ini'), 'utf8').catch(() => '');
  const sysdir = config.match(/^image\.sysdir\.1=(.+)$/m)?.[1]?.trim();
  if (!sysdir) return null;
  return sdks.find(sdk => existsSync(path.join(sdk, sysdir))) ?? null;
}

export async function compatibleAvd(name, architecture, avdHome = defaultAvdHome()) {
  const pointer = await readFile(path.join(avdHome, `${name}.ini`), 'utf8').catch(() => '');
  const avdPath = pointer.match(/^path=(.+)$/m)?.[1] ?? path.join(avdHome, `${name}.avd`);
  const config = await readFile(path.join(avdPath, 'config.ini'), 'utf8').catch(() => '');
  const abi = config.match(/^abi\.type=(.+)$/m)?.[1]?.trim();
  if (!abi) return false;
  return architecture === 'arm64' ? abi.startsWith('arm64') : !abi.startsWith('arm64');
}

const emulatorProcess = async pid => /qemu|emulator/.test(await run(await resolveBinary('ps', { extraDirs: ['/bin', '/usr/bin'] }), ['-p', String(pid), '-o', 'comm=']).catch(() => ''));

/** The command line of the emulator that holds a virtual device: by its process id where `ps` exists, by the `-avd` name on Windows (where the lock does not name the process). */
async function emulatorCommandLine(pid, name, platform = process.platform) {
  if (platform !== 'win32') return run(await resolveBinary('ps', { extraDirs: ['/bin', '/usr/bin'] }), ['-p', String(pid), '-o', 'args=']);
  const lines = await run(await resolveBinary('powershell'), ['-NoProfile', '-NonInteractive', '-Command', "Get-CimInstance Win32_Process | Where-Object { $_.CommandLine -like '*-avd *' } | ForEach-Object { $_.CommandLine }"], 15000);
  return lines.split(/\r?\n/).find(line => new RegExp(`-avd\\s+${name.replaceAll('.', '\\.')}(\\s|$)`).test(line)) ?? '';
}

/** Whether an emulator holds this virtual device now, window or not: its lock names a live emulator process. */
export async function avdRunning(name, { avdHome = defaultAvdHome(), isEmulator = emulatorProcess, platform = process.platform } = {}) {
  const pointer = await readFile(path.join(avdHome, `${name}.ini`), 'utf8').catch(() => '');
  const lock = path.join(pointer.match(/^path=(.+)$/m)?.[1] ?? path.join(avdHome, `${name}.avd`), 'hardware-qemu.ini.lock');
  if (platform === 'win32') return existsSync(lock);
  const pid = Number.parseInt(await readFile(lock, 'utf8').catch(() => ''), 10);
  return Number.isInteger(pid) && await isEmulator(pid);
}

/** A crashed emulator leaves its lock behind and the pid is reused later: the next boot then refuses to start with "same AVD" while nothing runs. */
export async function clearStaleAvdLock(name, { avdHome = defaultAvdHome(), isEmulator = emulatorProcess } = {}) {
  if (process.platform === 'win32') return false;
  const pointer = await readFile(path.join(avdHome, `${name}.ini`), 'utf8').catch(() => '');
  const lock = path.join(pointer.match(/^path=(.+)$/m)?.[1] ?? path.join(avdHome, `${name}.avd`), 'hardware-qemu.ini.lock');
  const pid = Number.parseInt(await readFile(lock, 'utf8').catch(() => ''), 10);
  if (!Number.isInteger(pid) || await isEmulator(pid)) return false;
  await rm(lock, { force: true });
  return true;
}

const RUNNER_AVD = /^mobile-runner-\d+$/;
/** The name of the virtual device the Runner creates for an Android version; only names of this form are the Runner's to remove. */
export const runnerAvdName = apiLevel => `mobile-runner-${apiLevel}`;

/** The virtual devices the Runner created, never the person's own: each one's folder and pointer file, and whether an emulator holds it now. */
export async function runnerAvds({ avdHome = defaultAvdHome(), isEmulator = emulatorProcess, platform = process.platform } = {}) {
  const names = (await readdir(avdHome).catch(() => [])).filter(name => name.endsWith('.ini')).map(name => name.slice(0, -4)).filter(name => RUNNER_AVD.test(name));
  return Promise.all(names.map(async name => {
    const pointer = path.join(avdHome, `${name}.ini`), own = path.join(avdHome, `${name}.avd`);
    const written = (await readFile(pointer, 'utf8').catch(() => '')).match(/^path=(.+)$/m)?.[1]?.trim();
    // A pointer edited to a folder outside the AVD home is not followed: only what sits in that home is removed.
    const folder = written && path.resolve(written).startsWith(path.resolve(avdHome) + path.sep) ? path.resolve(written) : own;
    const lock = path.join(folder, 'hardware-qemu.ini.lock');
    const pid = Number.parseInt(await readFile(lock, 'utf8').catch(() => ''), 10);
    const running = platform === 'win32' ? existsSync(lock) : Number.isInteger(pid) && await isEmulator(pid);
    return { name, paths: [folder, pointer], running };
  }));
}

export function androidSdkPath(env = process.env, platform = process.platform) {
  const standard = platform === 'darwin' ? path.join(homedir(), 'Library/Android/sdk')
    : platform === 'win32' ? path.join(env.LOCALAPPDATA ?? homedir(), 'Android/Sdk') : path.join(homedir(), 'Android/Sdk');
  // The SDK the Runner installed is the fallback when the user has none of their own.
  const runnerOnly = !existsSync(path.join(standard, 'platform-tools')) && existsSync(path.join(managedAndroidSdk, 'platform-tools'));
  // A variable that points at a folder that is not there (a stale profile) must not hide the SDK that is.
  return [env.ANDROID_HOME, env.ANDROID_SDK_ROOT].find(dir => dir && existsSync(dir)) ?? (runnerOnly ? managedAndroidSdk : standard);
}

/** Every SDK a virtual device may live in: the one the Runner builds with first, then the one it installs emulators into. */
export const androidSdks = (env = process.env) => [...new Set([androidSdkPath(env), managedAndroidSdk])];

/** Makes the device's own localhost:port reach this machine's port over USB; the returned function removes it. */
export async function reversePort(serial, port) {
  const adb = await androidTool('adb');
  await run(adb, ['-s', serial, 'reverse', `tcp:${port}`, `tcp:${port}`], 10000);
  return () => run(adb, ['-s', serial, 'reverse', '--remove', `tcp:${port}`], 10000).catch(() => {});
}

export async function androidTool(name, env = process.env, sdk = androidSdkPath(env)) {
  if (name === 'aapt2') {
    // Newest installed build-tools carries the aapt2 that can read current APKs.
    const versions = (await readdir(path.join(sdk, 'build-tools')).catch(() => []))
      .sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
    for (const version of versions) {
      try { return await resolveBinary('aapt2', { extraDirs: [path.join(sdk, 'build-tools', version)], env: { PATH: '' } }); } catch { /* next */ }
    }
    throw new RunnerError('TOOLCHAIN_MISSING', { tool: 'aapt2' });
  }
  const dir = name === 'emulator' ? 'emulator' : 'platform-tools';
  try { return await resolveBinary(name, { extraDirs: [path.join(sdk, dir)], env }); }
  catch { throw new RunnerError('TOOLCHAIN_MISSING', { tool: name }); }
}

async function xcrun() {
  requireCondition(process.platform === 'darwin', 'TOOLCHAIN_MISSING');
  try { return await resolveBinary('xcrun'); } catch { throw new RunnerError('TOOLCHAIN_MISSING', { tool: 'xcrun' }); }
}

// One `pm list users` per connected device is enough for the picker; the entry goes away with the device.
const PROFILE_TTL_MS = 60000;
const profileCache = new Map();
async function cachedProfiles(adb, serial) {
  const hit = profileCache.get(serial);
  if (hit && Date.now() - hit.at < PROFILE_TTL_MS) return hit.profiles;
  const listing = await run(adb, ['-s', serial, 'shell', 'pm', 'list', 'users'], 5000).catch(() => '');
  const profiles = androidProfiles(parseAndroidUsers(listing));
  profileCache.set(serial, { at: Date.now(), profiles });
  return profiles;
}

/** The target a person or an agent means: the exact id, or else the device by its name ("mobile-runner-36", "iPhone 16"), ignoring case. A name several devices share picks the running one, and stays undefined when that does not settle it. */
export function findTarget(targets, requested) {
  if (!requested) return undefined;
  const exact = targets.find(item => item.id === requested);
  if (exact) return exact;
  const wanted = requested.toLowerCase();
  const named = targets.filter(item => item.name.toLowerCase() === wanted);
  const candidates = named.length ? named : targets.filter(item => item.name.toLowerCase().startsWith(`${wanted} (`));
  if (candidates.length <= 1) return candidates[0];
  const running = candidates.filter(item => item.state === 'ATTACHED');
  return running.length === 1 ? running[0] : undefined;
}

const ADB_PROBLEM_STATES = { unauthorized: 'UNAUTHORIZED', offline: 'OFFLINE', 'no permissions': 'NO_PERMISSIONS', authorizing: 'CONNECTING', connecting: 'CONNECTING' };

/** What `adb devices -l` shows as picker entries. A phone that adb sees but cannot use is listed with its own state, so the person is told why instead of finding nothing. Only a phone is physical: an emulator that adb reports offline is just not up yet. */
export function androidAdbTargets(devices) {
  return devices.flatMap(device => {
    const physical = !device.id.startsWith('emulator-');
    const connection = wirelessSerial(device.id) ? 'wifi' : 'usb';
    if (device.attached) return [{ id: device.id, name: physical ? device.model ?? device.id : device.id, state: 'ATTACHED', ...(physical ? { physical, connection } : {}) }];
    return physical && ADB_PROBLEM_STATES[device.state] ? [{ id: device.id, name: device.model ?? device.id, state: ADB_PROBLEM_STATES[device.state], physical, connection }] : [];
  });
}

/** Running devices plus bootable virtual ones, so the user can pick before building. */
export async function listTargets(platform, { strict = false } = {}) {
  if (platform === 'android') {
    const adb = await androidTool('adb');
    const found = androidAdbTargets(parseAdbDevices(await run(adb, ['devices', '-l'])));
    for (const serial of profileCache.keys()) if (!found.some(device => device.id === serial)) profileCache.delete(serial);
    const attached = await Promise.all(found.map(async device => {
      if (device.state !== 'ATTACHED') return device;
      const profiles = await cachedProfiles(adb, device.id);
      return { ...device, ...(profiles.length ? { profiles } : {}) };
    }));
    const architecture = await hostAvdArchitecture();
    const sdks = androidSdks();
    const emulatorSdk = sdks.find(sdk => existsSync(path.join(sdk, 'emulator')));
    const names = (await run(await androidTool('emulator', process.env, emulatorSdk), ['-list-avds']).catch(() => '')).split('\n').map(line => line.trim())
      .filter(name => /^[A-Za-z0-9._-]+$/.test(name));
    const avds = (await Promise.all(names.map(async name => {
      if (!(await compatibleAvd(name, architecture))) return null;
      const sdk = await avdImageSdk(name, sdks);
      return { id: `avd:${name}`, name, state: sdk ? 'BOOTABLE' : 'IMAGE_MISSING', ...(sdk ? { sdk } : {}), ...(isCreatedAvd(name) ? { created: true } : {}) };
    }))).filter(Boolean);
    return [...attached, ...avds];
  }
  requireCondition(platform === 'ios', 'UNSUPPORTED_PROFILE');
  const parsed = JSON.parse(await run(await xcrun(), ['simctl', 'list', 'devices', 'available', '--json']));
  const physical = await physicalIosTargets({ strict });
  return [...physical, ...Object.entries(parsed.devices ?? {}).filter(([runtime]) => /iOS/.test(runtime)).flatMap(([runtime, devices]) => devices
    .filter(device => device.isAvailable !== false && /^[A-F0-9-]{36}$/i.test(device.udid))
    .map(device => ({ id: device.udid, name: `${device.name} (${runtime.split('.').pop().replace('-', ' ').replace(/-/g, '.')})`, state: device.state === 'Booted' ? 'ATTACHED' : 'BOOTABLE', ...(isCreatedSimulator(device.name) ? { created: true } : {}) })))
    .sort((a, b) => (a.state === 'ATTACHED' ? -1 : 0) - (b.state === 'ATTACHED' ? -1 : 0))];
}

/** What names a device the same before and after it is turned on: an emulator is its virtual device (`avd:name`) whether it is off (`avd:name`) or running (`emulator-5554`); every other device keeps its id. */
export async function deviceIdentity(platform, id) {
  if (platform !== 'android' || !id.startsWith('emulator-') || !deviceId.test(id)) return id;
  const name = await avdNameOf(await androidTool('adb'), id);
  return name ? `avd:${name}` : id;
}

/** The virtual device a running emulator was started from; empty while it cannot answer yet. */
async function avdNameOf(adb, serial) {
  return (await run(adb, ['-s', serial, 'shell', 'getprop', 'ro.boot.qemu.avd_name'], 5000).catch(() => '')).trim() ||
    (await run(adb, ['-s', serial, 'shell', 'getprop', 'ro.kernel.qemu.avd_name'], 5000).catch(() => '')).trim(); // older emulators
}

/** Two starts of the same virtual device boot it once: the second finds it running. */
const emulatorBoots = new Map();
async function oneBootPerAvd(name, boot) {
  const previous = emulatorBoots.get(name) ?? Promise.resolve();
  const current = previous.catch(() => {}).then(boot);
  const settled = current.catch(() => {});
  emulatorBoots.set(name, settled);
  try { return await current; } finally { if (emulatorBoots.get(name) === settled) emulatorBoots.delete(name); }
}

/** Whether the emulator's default network is validated (Android probes the internet; Capacitor's Network plugin reports "offline" when it is not). */
export const networkValidated = dump => /NetworkAgentInfo\{network\{\d+\}[\s\S]{0,1500}?Capabilities: [^\n]*\bVALIDATED\b/.test(dump);

/**
 * Behind a VPN or corporate TLS inspection the HTTPS probe fails and the emulator stays "not validated": apps then say the phone is offline.
 * The probe goes over HTTP instead and the network is renewed. Every emulator a session uses gets it (a physical phone is never touched);
 * the answer says whether the emulator ended up online, so the session can say so instead of opening an app that sees no internet.
 */
async function validateEmulatorNetwork(adb, serial) {
  const shell = (...args) => run(adb, ['-s', serial, 'shell', ...args], 15000);
  const online = async () => networkValidated(await shell('dumpsys', 'connectivity'));
  try {
    if (await online()) return true;
    for (const key of ['captive_portal_https_url', 'captive_portal_http_url']) await shell('settings', 'put', 'global', key, 'http://connectivitycheck.gstatic.com/generate_204');
    await shell('svc', 'data', 'disable'); await delay(2000); await shell('svc', 'data', 'enable');
    for (let tries = 0; tries < 10; tries++) { if (await online()) return true; await delay(2000); }
    return false;
  } catch { return undefined; }
}
const withNetwork = async (adb, target) => (await validateEmulatorNetwork(adb, target.id)) === false ? { ...target, offline: true } : target;

/**
 * The patience of a boot: no total limit, because each step it reaches (emulator started, listed by adb, boot completed, animation over) renews the wait.
 * Only `idleMs` stuck on one step ends it (or the generous total ceiling), and the error says which step.
 */
export function bootPatience(idleMs, ceilingMs = LONG_OPERATION_CEILING_MS) {
  let stage = 'start', expired = false;
  const idle = createIdleDeadline(idleMs, () => { expired = true; }, { ceilingMs, onCeiling: () => { expired = true; } });
  return { progress(next) { if (next !== stage) { stage = next; idle.touch(); } }, expired: () => expired, stage: () => stage, clear: () => idle.clear(), timeout: () => new RunnerError('DEVICE_BOOT_TIMEOUT', { stage }) };
}

async function waitAndroidBoot(adb, serial, signal, patience) {
  patience.progress('boot');
  while (!patience.expired()) {
    signal?.throwIfAborted();
    const booted = await run(adb, ['-s', serial, 'shell', 'getprop', 'sys.boot_completed'], 5000).catch(() => '');
    if (booted.trim() === '1') {
      // The boot animation is the last step; a device that does not report it is done.
      const animation = await run(adb, ['-s', serial, 'shell', 'getprop', 'init.svc.bootanim'], 5000).catch(() => '');
      if (animation.trim() !== 'running') return;
      patience.progress('animation');
    }
    await delay(2000);
  }
  throw patience.timeout();
}

/** Whether an online device holds `adb reverse` routes: a restart of the adb server would drop them for the sessions using them. */
async function holdsReverseRoutes(adb, devices) {
  for (const device of devices.filter(item => item.attached)) {
    if ((await run(adb, ['-s', device.id, 'reverse', '--list'], 5000).catch(() => '')).trim()) return true;
  }
  return false;
}

/** `adb devices`, with one adb server restart when it lists an offline device (a stale server is the usual cause); with reverse routes in use it only waits for the device to come back. */
async function adbDevices(adb, onRepair) {
  let devices = parseAdbDevices(await run(adb, ['devices', '-l']));
  if (!devices.some(device => device.state === 'offline')) return devices;
  if (await holdsReverseRoutes(adb, devices)) {
    for (let attempt = 0; attempt < 3 && devices.some(device => device.state === 'offline'); attempt++) {
      await delay(2000);
      devices = parseAdbDevices(await run(adb, ['devices', '-l']));
    }
    return devices;
  }
  await run(adb, ['kill-server']).catch(() => {});
  await run(adb, ['start-server'], 30000);
  onRepair?.('adb reiniciado para reconectar aparelhos offline');
  return parseAdbDevices(await run(adb, ['devices', '-l']));
}

/**
 * Returns an attached device id. Requested AVDs/simulators are booted; without a choice the
 * first attached device wins, else the first bootable one is started. The emulator starts without its
 * own window (the Runner shows its screen). `booted` is true only for a virtual device this call turned on: a device that was already on is never marked, and a boot
 * that fails or is cancelled turns its device off again, so no half-started emulator is left slowing the computer.
 */
export async function ensureTarget(platform, requested, { signal, idleMs = 240000, onRepair, dnsServers = [], list = listTargets, window = false } = {}) {
  const targets = await list(platform, { strict: isPhysicalIos(requested) });
  // A physical device (iPhone or Android phone) is only used when picked: nobody should find an unexpected build on their phone.
  let target = chooseTarget(targets, requested);
  // An Android phone adb lists as unauthorized or offline goes through the check below, which reports the cause (and restarts adb for offline).
  if (platform === 'android' && target?.physical && target.state !== 'ATTACHED') target = undefined;
  if (!target && platform === 'android' && requested && !requested.startsWith('avd:')) {
    const device = (await adbDevices(await androidTool('adb'), onRepair)).find(item => item.id === requested);
    requireCondition(!['unauthorized', 'authorizing', 'connecting'].includes(device?.state), 'DEVICE_NOT_READY');
    requireCondition(device?.state !== 'no permissions', 'DEVICE_NO_PERMISSIONS');
    if (device?.attached) target = { id: device.id, name: device.model ?? device.id, state: 'ATTACHED', physical: !device.id.startsWith('emulator-') };
  }
  requireCondition(target, 'DEVICE_UNREACHABLE');
  requireCondition(target.state !== 'IMAGE_MISSING', 'AVD_IMAGE_MISSING');
  // A physical device is never "booted": it is used while reachable and otherwise reported with its cause and action.
  if (target.physical) { requireCondition(target.state === 'ATTACHED', 'DEVICE_UNREACHABLE'); return target; }
  if (target.state === 'ATTACHED') return platform === 'android' ? withNetwork(await androidTool('adb'), target) : target;
  if (platform === 'ios') {
    const tool = await xcrun();
    let booted = true;
    await run(tool, ['simctl', 'boot', target.id], 120000).catch(error => { if (!/Booted/.test(String(error.stderr))) throw toolFailure('DEVICE_BOOT_FAILED', error, 'Simulador'); booted = false; });
    try {
      // bootstatus prints each step it waits on, so the wait renews with every line and only silence ends it.
      await runIdle(tool, ['simctl', 'bootstatus', target.id, '-b'], { signal, idleMs }).catch(error => { throw error?.idle || error?.ceiling ? new RunnerError('DEVICE_BOOT_TIMEOUT', { stage: 'simulator' }) : error; });
    } catch (error) {
      if (booted) await run(tool, ['simctl', 'shutdown', target.id], 60000).catch(() => {});
      throw error;
    }
    // No Simulator window: the session panel shows and drives the device.
    return { ...target, state: 'ATTACHED', ...(booted ? { booted } : {}) };
  }
  const adb = await androidTool('adb');
  return oneBootPerAvd(target.name, async () => {
    // The list shows an AVD as bootable even while it runs (or while another start of it was booting); booting it twice would fail.
    const attached = parseAdbDevices(await run(adb, ['devices'])).filter(device => device.attached && device.id.startsWith('emulator-'));
    for (const running of attached) {
      const name = await avdNameOf(adb, running.id);
      if (name === target.name) return withNetwork(adb, { id: running.id, name, state: 'ATTACHED' });
    }
    const before = new Set((await adbDevices(adb, onRepair)).map(device => device.id));
    await clearStaleAvdLock(target.name);
    // The emulator must run from the SDK that holds the AVD's image, or it cannot find it.
    const child = spawn(await androidTool('emulator', process.env, target.sdk), ['-avd', target.name, '-no-boot-anim', ...(window ? [] : ['-no-window']), '-no-audio', ...(dnsServers.length ? ['-dns-server', dnsServers.join(',')] : [])],
      { detached: true, stdio: 'ignore', shell: false, env: { ...process.env, ANDROID_SDK_ROOT: target.sdk, ANDROID_HOME: target.sdk } });
    let launchError = false, ours;
    child.once('error', () => { launchError = true; });
    // Recorded while it runs: a Runner that dies before turning it off finds it at its next start and ends it.
    void childRegistry.remember(child.pid);
    child.once('exit', () => { void childRegistry.forget(child.pid); });
    child.unref();
    const patience = bootPatience(idleMs);
    try {
      while (!patience.expired()) {
        signal?.throwIfAborted();
        if (launchError || child.exitCode !== null || child.signalCode !== null) throw new RunnerError('DEVICE_BOOT_FAILED');
        // Another emulator booting at the same time shows up as new too: only the one started from this virtual device is ours.
        let serial;
        for (const device of parseAdbDevices(await run(adb, ['devices'])).filter(item => !before.has(item.id) && item.id.startsWith('emulator-'))) {
          if (await avdNameOf(adb, device.id) === target.name) { serial = device.id; break; }
        }
        if (serial) { ours = serial; patience.progress('listed'); await waitAndroidBoot(adb, serial, signal, patience); return withNetwork(adb, { id: serial, name: target.name, state: 'ATTACHED', booted: true }); }
        await delay(2000);
      }
      throw patience.timeout();
    } catch (error) {
      // The emulator this call started is turned off with the boot: listed by adb, by its own command; not yet, by its process.
      if (ours) await powerOffEmulator(ours, { adb }).catch(() => {}); else if (child.pid) await killTree(child.pid).catch(() => {});
      throw error;
    } finally { patience.clear(); }
  });
}

/**
 * Android user the app goes to: the personal profile, unless `choice` says otherwise.
 * Returns null when the device cannot list users (no multi-user support) and nothing was asked for.
 */
export async function androidProfile(device, choice, adb) {
  requireCondition(deviceId.test(device), 'COMMAND_INVALID');
  adb ??= await androidTool('adb');
  const listing = await run(adb, ['-s', device, 'shell', 'pm', 'list', 'users'], 10000).catch(() => '');
  const users = parseAndroidUsers(listing);
  if (!users.length) {
    if (choice === undefined) return null;
    throw new RunnerError('ANDROID_PROFILE_NOT_FOUND', { profile: 'user' });
  }
  return chooseAndroidUser(users, choice);
}

/** Launcher component of the app inside one Android user; `am start -p` does not resolve it. */
async function androidLauncher(adb, device, userId, appId) {
  const out = await run(adb, ['-s', device, 'shell', 'cmd', 'package', 'resolve-activity', '--brief', '--user', String(userId),
    '-a', 'android.intent.action.MAIN', '-c', 'android.intent.category.LAUNCHER', appId], 10000).catch(() => '');
  const found = out.trim().split(/\r?\n/).pop()?.match(/^[\w.$]+\/[\w.$]+$/)?.[0];
  if (found) return found;
  // A managed profile can refuse the cross-user query from the shell: the package's own table names its launcher.
  const dump = await run(adb, ['-s', device, 'shell', 'dumpsys', 'package', appId], 15000).catch(() => '');
  return dump.match(/android\.intent\.action\.MAIN:\s+\w+ ([\w.$]+\/[\w.$]+) filter/)?.[1];
}

export async function appPid(adb, device, appId, exec = run) {
  for (let attempt = 0; ; attempt++) {
    try { return (await exec(adb, ['-s', device, 'shell', 'pidof', appId], 15000)).trim(); }
    catch (error) { if (error.code === 1 || attempt >= 2) return ''; }
  }
}

const LOCK_WAIT_MS = 5 * 60000;
/** Android says the lock screen is up only when it is: no such line means unlocked, never a false "locked". */
export async function androidLocked(adb, device, exec = run) {
  const out = await exec(adb, ['-s', device, 'shell', 'dumpsys', 'window'], 15000).catch(() => '');
  return /\b(?:mShowingLockscreen|mDreamingLockscreen|isKeyguardShowing|isStatusBarKeyguard)=true\b/.test(out);
}
/** A locked device waits for the person to unlock it (told once); Stop ends the wait, and only the time limit fails. */
export async function waitWhileLocked(isLocked, { signal, onLocked, timeoutMs = LOCK_WAIT_MS, intervalMs = 2000 }) {
  if (!(await isLocked())) return;
  await onLocked?.();
  for (const end = Date.now() + timeoutMs; Date.now() < end;) {
    await delay(intervalMs, undefined, { signal });
    if (!(await isLocked())) return;
  }
  throw new RunnerError('ANDROID_DEVICE_LOCKED');
}
/** iOS only says it is locked by refusing: the same call is retried while the person unlocks. */
async function retryWhileLocked(call, fallback, { signal, onLocked, timeoutMs = LOCK_WAIT_MS }) {
  for (const end = Date.now() + timeoutMs; ;) {
    try { return await call(); }
    catch (error) {
      const failure = error instanceof RunnerError ? error : iosDeviceFailure(error, fallback);
      if (failure.code !== 'IOS_DEVICE_LOCKED' || Date.now() > end) throw failure;
      await onLocked?.();
      await delay(3000, undefined, { signal });
    }
  }
}

const STORE_INSTALLERS = /installerPackageName=(?:com\.android\.vending|com\.sec\.android\.app\.samsungapps|com\.huawei\.appmarket|com\.amazon\.venezia)\b/;

/**
 * Every install starts clean: the app already on the device with this exact id is uninstalled first, so no old data or cache survives. Another environment's app has another
 * id and is never touched. An app from a store or a build that is not a development build holds the person's real data: it is only removed when `confirm` says the person
 * allowed it; otherwise it stays, the install goes over it, and `kept` says why. Returns `{ reinstalled, kept }`.
 */
export async function removeDebugInstall(adb, device, appId, profile, { exec = run, confirm } = {}) {
  const user = profile ? ['--user', String(profile.id)] : [];
  const present = await exec(adb, ['-s', device, 'shell', 'pm', 'path', ...user, appId], 15000).then(out => /package:/.test(out), () => false);
  if (!present) return { reinstalled: false };
  const dump = await exec(adb, ['-s', device, 'shell', 'dumpsys', 'package', appId], 20000).catch(() => '');
  const kept = STORE_INSTALLERS.test(dump) ? 'store' : /(?:pkgFlags|flags)=\[[^\]]*\bDEBUGGABLE\b/.test(dump) ? undefined : 'release';
  if (kept && !(await confirm?.({ appId, device, source: kept }))) return { reinstalled: false, kept };
  await (profile ? exec(adb, ['-s', device, 'shell', 'pm', 'uninstall', '--user', String(profile.id), appId], 60000) : exec(adb, ['-s', device, 'uninstall', appId], 60000)).catch(() => {});
  return { reinstalled: true };
}

const checkedApp = (device, appId) => requireCondition(deviceId.test(device) && appIdPattern.test(appId), 'COMMAND_INVALID');

const ADB_INSTALL_IDLE_MS = 120000;
const IPHONE_PROGRESS_IDLE_MS = 25000;
const IPHONE_START_IDLE_MS = 120000;
const wirelessSerial = serial => /:\d+$|_adb-tls-|^adb-/.test(serial);

/** The cable's serial for a device the Runner reaches by Wi-Fi, when the same phone is also plugged in; nothing otherwise. */
export async function cableSerialFor(adb, device, exec = run) {
  if (!wirelessSerial(device)) return undefined;
  const id = (await exec(adb, ['-s', device, 'shell', 'getprop', 'ro.serialno'], 10000).catch(() => '')).trim();
  if (!id) return undefined;
  const listed = await exec(adb, ['devices'], 10000).catch(() => '');
  return listed.split(/\r?\n/).map(line => line.split(/\s+/)).find(([serial, state]) => serial === id && state === 'device')?.[0];
}

/** `adb install` that ends on silence: a stalled transfer is cut and tried once more (by cable when the phone is also plugged in), then reported as stalled. */
async function adbInstall(adb, device, args, { signal, idleMs = ADB_INSTALL_IDLE_MS, exec = runIdle, cable = cableSerialFor } = {}) {
  let serial = device;
  for (let attempt = 0; ; attempt++) {
    try { return await exec(adb, ['-s', serial, 'install', ...args], { idleMs, signal }); }
    catch (error) {
      if (!error?.idle) throw error;
      if (attempt >= 1 || signal?.aborted) throw new RunnerError('ANDROID_INSTALL_STALLED');
      serial = (await cable(adb, device)) ?? device;
    }
  }
}

/** Installs through the owner and then adds the app to the work profile: a managed profile often refuses `install --user` from the shell but accepts `install-existing`. */
async function installInProfile(adb, device, profile, appId, artifact, { signal, exec = run, install = adbInstall } = {}) {
  await install(adb, device, ['-r', '-t', '-d', artifact], { signal }).catch(error => { throw error instanceof RunnerError ? error : androidInstallFailure(error, profile); });
  const added = await exec(adb, ['-s', device, 'shell', 'pm', 'install-existing', '--user', String(profile.id), appId], 60000).catch(error => { throw androidInstallFailure(error, profile); });
  if (!/installed for user/i.test(added)) throw androidInstallFailure({ stderr: added }, profile);
}

/** Installs on an iPhone with real progress: devicectl's percentages become `onProgress` messages (every 10%), a transfer silent for seconds is cut, tried once more, and then reported by its cause. */
export async function installOnIphone(device, artifact, { signal, onProgress, ctl = devicectl, transportOf = iphoneTransport } = {}) {
  const id = coreDeviceId(device);
  let announced = -10;
  for (let attempt = 0; ; attempt++) {
    const quiet = new AbortController();
    const forward = () => quiet.abort();
    signal?.addEventListener('abort', forward, { once: true });
    let last = Date.now(), seen = false, stalled = false;
    const watch = setInterval(() => { if (seen && Date.now() - last > IPHONE_PROGRESS_IDLE_MS) { stalled = true; quiet.abort(); } }, 2000);
    watch.unref?.();
    try {
      return await ctl(['device', 'install', 'app', '--device', id, artifact], 300000, { idleMs: IPHONE_START_IDLE_MS, signal: quiet.signal, quiet: false, onOutput: text => {
        last = Date.now();
        const percent = [...text.matchAll(/(\d{1,3})\s?%/g)].map(match => Number(match[1])).filter(value => value <= 100).pop();
        if (percent === undefined) return;
        seen = true;
        if (percent >= announced + 10 || percent === 100) { announced = percent; onProgress?.(`Enviando o app ao iPhone… ${percent}%`); }
      } });
    } catch (error) {
      if (signal?.aborted) throw error;
      const cut = stalled || error?.idle;
      const wired = (cut || iosDeviceFailure(error, 'APP_INSTALL_FAILED').code === 'IOS_CONNECTION_LOST') ? await transportOf(id).catch(() => undefined) === 'wired' : undefined;
      if ((cut || wired !== undefined) && attempt < 1) { onProgress?.(wired ? 'A conexão com o iPhone oscilou. Tentando de novo…' : 'O envio ao iPhone parou. Tentando de novo…'); announced = -10; continue; }
      throw cut ? new RunnerError(wired ? 'IOS_CONNECTION_LOST' : 'IOS_INSTALL_STALLED') : error;
    } finally { clearInterval(watch); signal?.removeEventListener('abort', forward); }
  }
}

/** How the phone reaches this Mac now: `wired` (cable) or `localNetwork` (Wi-Fi), as devicectl lists it. */
async function iphoneTransport(id) {
  const { devices = [] } = await devicectl(['list', 'devices']);
  return devices.find(item => item.identifier === id)?.connectionProperties?.transportType;
}

/** Removes an app from an iPhone when it is a development build (`builtByDeveloper`) or the person allowed it; `kept` says why it stayed. */
export async function removeIphoneApp(device, appId, { ctl = devicectl, confirm } = {}) {
  const id = coreDeviceId(device);
  const { apps = [] } = await ctl(['device', 'info', 'apps', '--device', id, '--bundle-id', appId]).catch(() => ({}));
  const app = apps.find(item => item.bundleIdentifier === appId);
  if (!app) return { reinstalled: false };
  if (app.builtByDeveloper !== true && !(await confirm?.({ appId, device, source: 'store' }))) return { reinstalled: false, kept: 'store' };
  await ctl(['device', 'uninstall', 'app', '--device', id, appId]).catch(() => {});
  return { reinstalled: true };
}

/** Puts the app on the device, clean (see `removeDebugInstall`). The package is there when this returns; opening it is `launchApp`'s own step. `onProgress(message)` reports the transfer; `confirm({ appId, device, source })` asks the person before anything from a store is removed. */
export async function installApp(platform, device, artifact, appId, { signal, androidUser, onLocked, onProgress, confirm } = {}) {
  checkedApp(device, appId);
  if (platform === 'android') {
    const adb = await androidTool('adb');
    const profile = await androidProfile(device, androidUser, adb);
    const user = profile ? ['--user', String(profile.id)] : [];
    // A stopped work profile has no storage unlocked yet; -w returns once it is usable.
    if (profile && !profile.running) await run(adb, ['-s', device, 'shell', 'am', 'start-user', '-w', String(profile.id)], 60000).catch(() => { throw new RunnerError('ANDROID_PROFILE_NOT_RUNNING', { profile: profile.kind }); });
    const { reinstalled, kept } = await removeDebugInstall(adb, device, appId, profile, { confirm });
    onProgress?.(`Enviando o app ao aparelho…`);
    await adbInstall(adb, device, [...user, ...(reinstalled ? [] : ['-r']), '-t', '-d', artifact], { signal }).catch(async error => {
      if (error instanceof RunnerError) throw error;
      if (profile && androidProfileInstallRefused(error)) return installInProfile(adb, device, profile, appId, artifact, { signal });
      throw androidInstallFailure(error, profile);
    });
    return { reinstalled, ...(kept ? { kept } : {}) };
  }
  if (isPhysicalIos(device)) {
    const { reinstalled, kept } = await removeIphoneApp(device, appId, { confirm });
    await retryWhileLocked(() => installOnIphone(device, artifact, { signal, onProgress }), 'APP_INSTALL_FAILED', { signal, onLocked });
    return { reinstalled, ...(kept ? { kept } : {}) };
  }
  const tool = await xcrun();
  // The Simulator can have shut down while the app was building (a long build outlives it): it is switched on again before installing, which costs nothing when it is up.
  await run(tool, ['simctl', 'boot', device], 60000).catch(() => {});
  await run(tool, ['simctl', 'bootstatus', device, '-b'], 240000).catch(() => {});
  const present = await run(tool, ['simctl', 'get_app_container', device, appId], 15000).then(() => true, () => false);
  const reinstalled = present && await run(tool, ['simctl', 'uninstall', device, appId], 60000).then(() => true, () => false);
  await run(tool, ['simctl', 'install', device, artifact], 300000).catch(error => { throw toolFailure('APP_INSTALL_FAILED', error, 'Instalar o app'); });
  return { reinstalled };
}

/** Why the app just closed, as the platform recorded it; undefined when nothing was recorded (an iPhone keeps its crash reports on the device). */
export async function crashCause(platform, device, appId, { since = Date.now() - 120000, reports = path.join(homedir(), 'Library/Logs/DiagnosticReports') } = {}) {
  try {
    if (platform === 'android') return androidCrashCause(await run(await androidTool('adb'), ['-s', device, 'logcat', '-b', 'crash', '-d', '-t', '400'], 10000), appId);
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

/** Opens an installed app and proves its process exists; returns the observed pid. */
export async function launchApp(platform, device, appId, { signal, androidUser, onLocked } = {}) {
  checkedApp(device, appId);
  if (platform === 'android') {
    const adb = await androidTool('adb');
    const profile = await androidProfile(device, androidUser, adb);
    const user = profile ? ['--user', String(profile.id)] : [];
    await run(adb, ['-s', device, 'shell', 'am', 'force-stop', ...user, appId]).catch(() => {});
    // An app opened behind the lock screen looks started but nobody sees it: wait for the unlock first.
    // A lock without PIN (an emulator that just booted) is dismissed by the Runner; only a real lock needs the person.
    if (await androidLocked(adb, device)) await run(adb, ['-s', device, 'shell', 'wm', 'dismiss-keyguard']).then(() => delay(1000, undefined, { signal })).catch(() => {});
    await waitWhileLocked(() => androidLocked(adb, device), { signal, onLocked });
    if (profile) {
      const component = await androidLauncher(adb, device, profile.id, appId);
      requireCondition(component, 'APP_LAUNCH_FAILED', { cause: `${appId} não tem tela inicial no perfil ${profile.label ?? profile.id} do aparelho` });
      const started = await run(adb, ['-s', device, 'shell', 'am', 'start', ...user, '-n', component]).catch(error => { throw toolFailure('APP_LAUNCH_FAILED', error, 'Abrir o app'); });
      if (/Error/.test(started)) throw toolFailure('APP_LAUNCH_FAILED', { stdout: started }, 'Abrir o app');
    } else await run(adb, ['-s', device, 'shell', 'monkey', '-p', appId, '-c', 'android.intent.category.LAUNCHER', '1']).catch(error => { throw toolFailure('APP_LAUNCH_FAILED', error, 'Abrir o app'); });
    for (let i = 0; i < 15; i++) {
      signal?.throwIfAborted();
      const pid = await appPid(adb, device, appId);
      if (/^\d+/.test(pid)) {
        await delay(3000, undefined, { signal });
        const confirmed = await appPid(adb, device, appId);
        if (confirmed.split(/\s+/).includes(pid.split(/\s+/)[0])) return { pid: Number(pid.split(/\s+/)[0]), ...(profile?.hasWork ? { profile: profile.label } : {}) };
        throw await crashed(platform, device, appId);
      }
      await delay(1000);
    }
    throw new RunnerError('APP_LAUNCH_FAILED');
  }
  if (isPhysicalIos(device)) {
    const launched = await retryWhileLocked(() => devicectl(['device', 'process', 'launch', '--device', coreDeviceId(device), '--terminate-existing', appId], 60000), 'APP_LAUNCH_FAILED', { signal, onLocked });
    const pid = launched.process?.processIdentifier;
    requireCondition(pid > 0, 'APP_LAUNCH_FAILED');
    await delay(3000, undefined, { signal });
    if ((await stillRunning(platform, device, appId)) === false) throw await crashed(platform, device, appId);
    return { pid };
  }
  const tool = await xcrun();
  await run(tool, ['simctl', 'terminate', device, appId]).catch(() => {});
  const out = await run(tool, ['simctl', 'launch', device, appId], 60000).catch(error => { throw toolFailure('APP_LAUNCH_FAILED', error, 'Abrir o app'); });
  const pid = Number(out.match(/:\s*(\d+)\s*$/m)?.[1]);
  requireCondition(pid > 0, 'APP_LAUNCH_FAILED');
  await delay(3000, undefined, { signal });
  if ((await stillRunning(platform, device, appId)) === false) throw await crashed(platform, device, appId);
  return { pid };
}

/** Whether the app is on the device now, as the device itself says; any doubt (a tool that failed, a device that does not answer) is `false`. */
export async function appInstalled(platform, device, appId, { androidUser, ctl = devicectl } = {}) {
  try {
    checkedApp(device, appId);
    if (platform === 'android') {
      const adb = await androidTool('adb');
      const profile = await androidProfile(device, androidUser, adb);
      return /^package:/m.test(await run(adb, ['-s', device, 'shell', 'pm', 'path', ...(profile ? ['--user', String(profile.id)] : []), appId], 15000));
    }
    if (isPhysicalIos(device)) return Boolean((await ctl(['device', 'info', 'apps', '--device', coreDeviceId(device), '--bundle-id', appId])).apps?.[0]);
    return await run(await xcrun(), ['simctl', 'get_app_container', device, appId], 15000).then(() => true, () => false);
  } catch { return false; }
}

/** Takes the app the Runner installed for a session off the device; a device that does not answer leaves it, and the caller says so. Returns whether the command ran. */
export async function uninstallApp(platform, device, appId, { androidUser, ctl = devicectl } = {}) {
  try {
    checkedApp(device, appId);
    if (platform === 'android') {
      const adb = await androidTool('adb');
      const profile = await androidProfile(device, androidUser, adb);
      await (profile ? run(adb, ['-s', device, 'shell', 'pm', 'uninstall', '--user', String(profile.id), appId], 60000) : run(adb, ['-s', device, 'uninstall', appId], 60000));
    } else if (isPhysicalIos(device)) await ctl(['device', 'uninstall', 'app', '--device', coreDeviceId(device), appId]);
    else await run(await xcrun(), ['simctl', 'uninstall', device, appId], 60000);
    return true;
  } catch { return false; }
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
    return updateStamp(await run(await androidTool('adb'), ['-s', device, 'shell', 'dumpsys', 'package', appId], 20000));
  } catch { return undefined; }
}

/** Installs, opens and proves the process exists; the lock is told once per call. */
export async function installAndLaunch(platform, device, artifact, appId, { signal, androidUser, onLocked: notify, onProgress, confirm } = {}) {
  const onLocked = once(notify);
  const installed = await installApp(platform, device, artifact, appId, { signal, androidUser, onLocked, onProgress, confirm });
  return { ...await launchApp(platform, device, appId, { signal, androidUser, onLocked }), ...(installed?.reinstalled ? { reinstalled: true } : {}), ...(installed?.kept ? { kept: installed.kept } : {}) };
}

/** The device an install goes to: the one asked for or, with no choice, the first running virtual device, else the first bootable one. A phone is only used when picked. */
export function chooseTarget(targets, requested) {
  if (requested) return findTarget(targets, requested);
  const virtual = targets.filter(item => !item.physical);
  return virtual.find(item => item.state === 'ATTACHED') ?? virtual.find(item => item.state !== 'IMAGE_MISSING');
}

const versionPattern = /^\d+(\.\d+){0,2}$/;
export const androidVersionLabel = output => { const version = String(output).trim(); return versionPattern.test(version) ? `Android ${version}` : undefined; };
export const iosVersionLabel = version => versionPattern.test(version ?? '') ? `iOS ${version}` : undefined;
/** iOS version of a simulator, read from the runtime id it is listed under (`...SimRuntime.iOS-26-5`). */
export function simulatorVersionLabel(listing, udid) {
  const runtime = Object.entries(listing?.devices ?? {}).find(([, devices]) => devices.some(item => item.udid === udid))?.[0];
  return iosVersionLabel(runtime?.match(/iOS-(\d+(?:-\d+){0,2})$/)?.[1].replace(/-/g, '.'));
}

/** The OS name and version of the chosen device, or undefined when the system does not say. */
export async function osVersion(platform, device) {
  try {
    if (platform === 'android') return androidVersionLabel(await run(await androidTool('adb'), ['-s', device, 'shell', 'getprop', 'ro.build.version.release'], 10000));
    if (isPhysicalIos(device)) {
      const { devices = [] } = await devicectl(['list', 'devices']);
      return iosVersionLabel(devices.find(item => item.identifier === coreDeviceId(device))?.deviceProperties?.osVersionNumber);
    }
    return simulatorVersionLabel(JSON.parse(await run(await xcrun(), ['simctl', 'list', 'devices', 'available', '--json'])), device);
  } catch { return undefined; }
}

/** What an install needs to know about the device, as the device reports it; a fact it does not give is left out. */
export async function deviceFacts(platform, device) {
  const facts = { platform, physical: isPhysicalIos(device) };
  try {
    if (platform === 'android') {
      const adb = await androidTool('adb');
      const [abis, sdk] = await Promise.all([run(adb, ['-s', device, 'shell', 'getprop', 'ro.product.cpu.abilist'], 10000), run(adb, ['-s', device, 'shell', 'getprop', 'ro.build.version.sdk'], 10000)]);
      return { ...facts, abis: abis.trim().split(',').filter(Boolean), sdk: Number(sdk.trim()) || null };
    }
    const label = await osVersion(platform, device);
    return { ...facts, osVersion: label?.replace(/^\D+/, '') || null, ...(facts.physical ? { udid: await physicalUdid(device) ?? null } : {}) };
  } catch { return facts; }
}

/** Whether the app runs: `true` or `false` when detected, `undefined` when the device could not be asked (an iPhone whose devicectl failed), which never counts as "closed". */
export async function stillRunning(platform, device, appId, ctl = devicectl) {
  if (platform === 'android') return /^\d+/.test(await appPid(await androidTool('adb'), device, appId));
  if (isPhysicalIos(device)) return physicalAppProcess(device, appId, ctl).then(Boolean, () => undefined);
  const listing = await run(await xcrun(), ['simctl', 'spawn', device, 'launchctl', 'list'], 10000).catch(() => '');
  return simulatorAppRunning(listing, appId);
}

/** Where an iPhone app's executable lives. It holds while the app stays installed; a reinstall moves it to a new container, so a miss asks again. @type {Map<string, string>} */
const appUrls = new Map();

/**
 * The status of an app on a physical iPhone with one CoreDevice call per reading (its running processes). Only a reading that failed asks anything else:
 * whether the iPhone is still reachable, which is what tells 'DEVICE_LOST' from a call that merely did not answer.
 */
export function physicalAppStatus(device, appId, ctl = devicectl) {
  const key = `${coreDeviceId(device)}/${appId}`;
  if (!asking.has(key)) asking.set(key, readPhysicalAppStatus(device, appId, ctl).finally(() => asking.delete(key)));
  return asking.get(key);
}
/** The reading in progress per app: whoever asks while one runs gets its answer, so a device never has two readings at once. @type {Map<string, Promise<any>>} */
const asking = new Map();
async function readPhysicalAppStatus(device, appId, ctl) {
  const id = coreDeviceId(device), key = `${id}/${appId}`;
  try {
    const where = async () => {
      const found = (await ctl(['device', 'info', 'apps', '--device', id, '--bundle-id', appId])).apps?.[0]?.url;
      if (found) appUrls.set(key, found); else appUrls.delete(key);
      return found;
    };
    const cached = appUrls.get(key);
    let url = cached ?? await where();
    const { runningProcesses = [] } = await ctl(['device', 'info', 'processes', '--device', id]);
    const runs = at => Boolean(at) && runningProcesses.some(process => process.executable?.startsWith(at));
    if (!runs(url) && cached) url = await where();
    return runs(url) ? 'OPEN' : 'CLOSED';
  } catch {
    const listed = await ctl(['list', 'devices']).catch(() => null);
    if (!listed) return undefined;
    const found = (listed.devices ?? []).find(item => item.identifier === id);
    return !found || found.connectionProperties?.tunnelState === 'unavailable' ? 'DEVICE_LOST' : undefined;
  }
}

/** Whether this Simulator is booted; `undefined` when `simctl` could not be asked. */
export async function simulatorBooted(device, { read = run } = {}) {
  const listing = await read(await xcrun(), ['simctl', 'list', 'devices', '--json', device], 10000).catch(() => null);
  if (listing === null) return undefined;
  try { return Object.values(JSON.parse(listing).devices).flat().some(item => item.udid === device && item.state === 'Booted'); } catch { return undefined; }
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
    const listing = await read(await androidTool('adb'), ['devices'], 10000).catch(() => null);
    if (listing === null) return undefined;
    reachable = parseAdbDevices(listing).some(item => item.id === device && item.state === 'device');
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

/** `launchctl list` keeps a crashed app listed with "-" as its pid: only a numeric pid means it is running. */
export function simulatorAppRunning(listing, appId) {
  return listing.split(/\r?\n/).some(line => /^\d+\s/.test(line) && line.includes(appId));
}

export async function terminateApp(platform, device, appId) {
  if (platform === 'android') await run(await androidTool('adb'), ['-s', device, 'shell', 'am', 'force-stop', appId]).catch(() => {});
  else if (isPhysicalIos(device)) {
    const running = await physicalAppProcess(device, appId).catch(() => undefined);
    if (running) await devicectl(['device', 'process', 'terminate', '--device', coreDeviceId(device), '--pid', String(running.processIdentifier)]).catch(() => {});
  }
  else await run(await xcrun(), ['simctl', 'terminate', device, appId]).catch(() => {});
}

/** Current device screen as PNG bytes (the Simulator can also give JPEG, cheaper to encode); physical iPhones have no capture command. */
export async function captureScreen(platform, device, type = 'png') {
  requireCondition(deviceId.test(device) && !isPhysicalIos(device), 'SCREENSHOT_FAILED');
  if (platform === 'ios') {
    // Xcode 26 writes "-" as a file named "-" in the cwd instead of stdout: always use a private temporary file.
    const directory = await mkdtemp(path.join(tmpdir(), 'mr-shot-'));
    try {
      const file = path.join(directory, `screen.${type}`);
      await exec(await xcrun(), ['simctl', 'io', device, 'screenshot', `--type=${type}`, file], { timeout: 15000 });
      const png = await readFile(file);
      requireCondition(png.length > 24, 'SCREENSHOT_FAILED');
      return png;
    } finally { await rm(directory, { recursive: true, force: true }); }
  }
  const adb = await androidTool('adb');
  return new Promise((resolve, reject) => {
    const child = spawn(adb, ['-s', device, 'exec-out', 'screencap', '-p'], { shell: false, stdio: ['ignore', 'pipe', 'ignore'] });
    const chunks = [];
    const timer = setTimeout(() => child.kill(), 15000);
    child.stdout.on('data', chunk => chunks.push(chunk));
    child.once('error', reject);
    child.once('close', code => {
      clearTimeout(timer);
      const png = Buffer.concat(chunks);
      code === 0 && png.length > 24 ? resolve(png) : reject(new RunnerError('SCREENSHOT_FAILED'));
    });
  });
}

// A frame drawn before the app paints is one solid color, which deflates to almost nothing.
// shortcut: size heuristic, not pixel analysis; upgrade if a real screen compresses below 1/100 byte per pixel.
export const isBlankPng = png => png.length < png.readUInt32BE(16) * png.readUInt32BE(20) / 100;

/** The Simulator answers with a black frame until the app has drawn: retry until it has, or hand over the last frame at the limit. */
export async function captureRenderedScreen(platform, device, { intervalMs = 1000, limitMs = 10000 } = {}) {
  let png = await captureScreen(platform, device);
  for (const end = Date.now() + limitMs; platform === 'ios' && isBlankPng(png) && Date.now() < end;) {
    await delay(intervalMs);
    png = await captureScreen(platform, device);
  }
  return png;
}

/** PNG screenshot of the device screen, written to `file`. */
export async function screenshot(platform, device, file) {
  await writeFile(file, await captureScreen(platform, device), { mode: 0o600 });
}

const androidKeys = { back: 'KEYCODE_BACK', home: 'KEYCODE_HOME', apps: 'KEYCODE_APP_SWITCH', enter: 'KEYCODE_ENTER', delete: 'KEYCODE_DEL', tab: 'KEYCODE_TAB', escape: 'KEYCODE_ESCAPE' };
const CLEAR_MARGIN = 4;
const CLEAR_BATCH = 500;
const DRAG_HOLD_MS = 150;
const DRAG_STEPS = 8;
const printable = /^[\x20-\x7E]+$/;
const inputFailed = output => /(^|\n)\s*(Error|Usage:|Unknown command)/i.test(output);

/** adb `input text` treats spaces and shell metacharacters specially; escape them for the device shell. */
export function androidInputText(text) {
  return text.replace(/[\\'"`$&|;<>(){}*?!#~^[\]]/g, '\\$&').replace(/ /g, '%s');
}

/**
 * The `adb shell input` calls one gesture takes, as argument lists (pixels of the captured frame), each with the pause that follows it.
 * `clear` moves to the end and deletes `length` characters plus a small margin (one `keyevent` takes several key codes: AOSP `InputShellCommand`).
 * `drag` presses, moves in steps, waits and lifts (no fling: a list stops where it was dragged); the `swipe` it falls back to
 * on systems without `input motionevent` (API 30 and later) lets go while moving.
 */
export function androidInputPlan(input) {
  const step = (args, pauseMs = 0) => ({ args, pauseMs });
  switch (input.action) {
    case 'tap': return { steps: [step(['tap', String(input.x), String(input.y)])] };
    case 'long_press': return { steps: [step(['swipe', String(input.x), String(input.y), String(input.x), String(input.y), String(input.durationMs ?? 800)])] };
    case 'swipe': return { steps: [step(['swipe', String(input.x), String(input.y), String(input.x2), String(input.y2), String(input.durationMs ?? 250)])] };
    case 'drag': {
      const duration = input.durationMs ?? 400;
      const at = fraction => [String(Math.round(input.x + (input.x2 - input.x) * fraction)), String(Math.round(input.y + (input.y2 - input.y) * fraction))];
      const moves = Array.from({ length: DRAG_STEPS }, (_, index) => step(['motionevent', 'MOVE', ...at((index + 1) / DRAG_STEPS)], Math.round(duration / DRAG_STEPS)));
      return { steps: [step(['motionevent', 'DOWN', ...at(0)], DRAG_HOLD_MS), ...moves, step(['motionevent', 'UP', ...at(1)])],
        fallback: [step(['swipe', String(input.x), String(input.y), String(input.x2), String(input.y2), String(duration)])] };
    }
    case 'text':
      if (typeof input.text !== 'string' || !printable.test(input.text)) throw new RunnerError('OPERATION_UNSUPPORTED', { reason: 'O Android só recebe letras sem acento, números e símbolos comuns por aqui. Para acentos, escreva em um campo da página (WebView) pelo elemento dela.' });
      return { steps: [step(['text', androidInputText(input.text)])] };
    case 'key':
      if (!androidKeys[input.key]) throw new RunnerError('OPERATION_UNSUPPORTED', { reason: 'Avançar e recarregar não existem fora de uma página; use voltar, início, apps recentes, enter, apagar, tab ou esc.' });
      return { steps: [step(['keyevent', androidKeys[input.key]])] };
    case 'clear': {
      if (!Number.isInteger(input.length) || input.length < 0) throw new RunnerError('ARGUMENT_INVALID');
      const batches = [];
      for (let left = input.length + CLEAR_MARGIN; left > 0; left -= CLEAR_BATCH) batches.push(step(['keyevent', ...Array(Math.min(left, CLEAR_BATCH)).fill('KEYCODE_DEL')]));
      return { steps: [step(['keyevent', 'KEYCODE_MOVE_END']), ...batches] };
    }
    default: throw new RunnerError('DEVICE_ACTION_UNAVAILABLE');
  }
}

/**
 * Forwards one gesture to an Android device: pixel coordinates of the captured frame.
 * iPhone and Simulator take their gestures through WebDriverAgent, not here.
 */
export async function sendInput(platform, device, input, { adb, exec = run, sleep = delay } = {}) {
  requireCondition(platform === 'android' && deviceId.test(device), 'DEVICE_ACTION_UNAVAILABLE');
  const { steps, fallback } = androidInputPlan(input);
  const tool = adb ?? await androidTool('adb');
  const perform = async list => {
    for (const { args, pauseMs } of list) {
      const output = await exec(tool, ['-s', device, 'shell', 'input', ...args], 10000);
      if (inputFailed(String(output ?? ''))) throw new RunnerError('INPUT_UNSUPPORTED');
      if (pauseMs) await sleep(pauseMs);
    }
  };
  if (!fallback) return perform(steps);
  try { await perform(steps); } catch { await perform(fallback); }
}

/** Turns off a virtual device the Runner turned on: an emulator by its serial, a Simulator by its id. A physical device is never touched. */
export async function shutdownTarget(platform, device) {
  requireCondition(deviceId.test(device) && !isPhysicalIos(device), 'DEVICE_ACTION_UNAVAILABLE');
  if (platform === 'ios') await run(await xcrun(), ['simctl', 'shutdown', device], 60000);
  else await powerOffEmulator(device);
}

/** Shuts an emulator down. */
export async function powerOffEmulator(device, { adb, exec = run } = {}) {
  requireCondition(deviceId.test(device) && device.startsWith('emulator-'), 'DEVICE_ACTION_UNAVAILABLE');
  await exec(adb ?? await androidTool('adb'), ['-s', device, 'emu', 'kill'], 10000);
}

/**
 * Whether the emulator that holds this virtual device runs without a window (how the Runner starts them: `-no-window` is a separate `-headless` program).
 * Where the process cannot be read it counts as without one, so the person is offered the restart rather than nothing.
 */
export async function avdHeadless(name, { avdHome = defaultAvdHome(), readArgs = emulatorCommandLine, platform = process.platform } = {}) {
  requireCondition(/^[A-Za-z0-9._-]+$/.test(name), 'DEVICE_UNREACHABLE');
  const pointer = await readFile(path.join(avdHome, `${name}.ini`), 'utf8').catch(() => '');
  const lock = path.join(pointer.match(/^path=(.+)$/m)?.[1] ?? path.join(avdHome, `${name}.avd`), 'hardware-qemu.ini.lock');
  const pid = Number.parseInt(await readFile(lock, 'utf8').catch(() => ''), 10);
  const args = platform === 'win32' || Number.isInteger(pid) ? await readArgs(pid, name, platform).catch(() => '') : '';
  return !args || /-headless|-no-window/.test(args);
}

/** Whether adb still lists this emulator: it is not when its process ended (the person closed its window with the X). */
export async function emulatorAttached(serial) {
  requireCondition(deviceId.test(serial), 'DEVICE_ACTION_UNAVAILABLE');
  return parseAdbDevices(await run(await androidTool('adb'), ['devices'])).some(device => device.id === serial && device.attached);
}

/** Whether a running emulator already has a window of its own (one the person started, or this one after it was shown). */
export async function emulatorHasWindow(serial) {
  const name = await avdNameOf(await androidTool('adb'), serial);
  return Boolean(name) && !(await avdHeadless(name));
}

/**
 * Starts an emulator again from the same virtual device, with its own window or without one. A running emulator is shut down first: the window of an instance started with `-no-window`
 * cannot be shown (a different, headless program), and one with a window cannot lose it. An emulator whose window the person closed is already gone and only starts (`avd` names its virtual device then).
 */
export async function restartEmulator(serial, { avd, window = true, signal, idleMs, onRepair, dnsServers = [], list = listTargets, patienceMs = 60000, pollMs = 500 } = {}) {
  requireCondition(deviceId.test(serial) && serial.startsWith('emulator-'), 'DEVICE_ACTION_UNAVAILABLE');
  const adb = await androidTool('adb');
  const name = (await avdNameOf(adb, serial)) || avd?.replace(/^avd:/, '');
  requireCondition(name && /^[A-Za-z0-9._-]+$/.test(name), 'DEVICE_UNREACHABLE');
  if (parseAdbDevices(await run(adb, ['devices'])).some(device => device.id === serial)) await powerOffEmulator(serial, { adb });
  // The next start is refused while the old emulator still holds the virtual device: wait for adb to lose it and for its lock to go.
  const end = Date.now() + patienceMs;
  const gone = async () => !parseAdbDevices(await run(adb, ['devices'])).some(device => device.id === serial) && !(await avdRunning(name));
  while (!(await gone())) {
    signal?.throwIfAborted();
    requireCondition(Date.now() < end, 'DEVICE_BOOT_TIMEOUT', { stage: 'emulator' });
    await delay(pollMs);
  }
  return ensureTarget('android', `avd:${name}`, { signal, idleMs, onRepair, dnsServers, list, window });
}

export const reopenEmulatorWithWindow = (serial, options) => restartEmulator(serial, { ...options, window: true });

/** Opens the Simulator app on a device that is already running, without restarting anything. */
export async function openSimulatorWindow(udid, { exec = run, platform = process.platform } = {}) {
  requireCondition(platform === 'darwin', 'DEVICE_OPEN_UNSUPPORTED');
  requireCondition(/^[A-F0-9-]{36}$/i.test(udid), 'DEVICE_ACTION_UNAVAILABLE');
  await exec(await resolveBinary('open', { extraDirs: ['/usr/bin'] }), ['-a', 'Simulator', '--args', '-CurrentDeviceUDID', udid], 15000).catch(error => { throw toolFailure('DEVICE_OPEN_FAILED', error, 'Simulador'); });
}

const simulatorRunning = async exec => exec(await resolveBinary('pgrep', { extraDirs: ['/usr/bin'] }), ['-x', 'Simulator'], 5000).then(() => true, () => false);

// Both scripts use the system frameworks (the window list, the running-app quit request), never an Apple Event to another app: the packaged app needs no Automation permission from the person.
const SIMULATOR_WINDOWS = "ObjC.import('CoreGraphics'); ObjC.deepUnwrap(ObjC.castRefToObject($.CGWindowListCopyWindowInfo($.kCGWindowListOptionAll, $.kCGNullWindowID))).filter(window => window.kCGWindowOwnerName === 'Simulator' && window.kCGWindowLayer === 0 && window.kCGWindowBounds.Width >= 100 && window.kCGWindowBounds.Height >= 100).length";
const QUIT_SIMULATOR = "ObjC.import('AppKit'); const apps = $.NSRunningApplication.runningApplicationsWithBundleIdentifier('com.apple.iphonesimulator'); let asked = 0; for (let i = 0; i < apps.count; i++) if (apps.objectAtIndex(i).terminate) asked++; asked";

/**
 * Whether the Simulator app has a window open on this Mac. The app running with every window closed (the red button) is not "outside": the devices keep running and the picture stays in the Runner.
 * The window list names no device without the person's Screen Recording permission, so this says whether any Simulator window is open, not whose it is.
 */
export async function simulatorWindowOpen({ exec = run, platform = process.platform } = {}) {
  if (platform !== 'darwin' || !(await simulatorRunning(exec))) return false;
  return Number.parseInt(await exec(await resolveBinary('osascript', { extraDirs: ['/usr/bin'] }), ['-l', 'JavaScript', '-e', SIMULATOR_WINDOWS], 10000).catch(() => '1'), 10) > 0;
}

/**
 * Quits the Simulator app and leaves the devices booted: every Simulator window closes, the other simulators included, and they keep running. Quitting shuts the devices down unless the app's own
 * `DetachOnAppQuit` setting is on, so it is on only while the app quits and goes back to what it was (absent or not) after: the person's other Simulator settings are never changed.
 */
export async function closeSimulatorWindow({ exec = run, platform = process.platform, waitMs = 15000, pollMs = 250 } = {}) {
  requireCondition(platform === 'darwin', 'DEVICE_OPEN_UNSUPPORTED');
  if (!(await simulatorRunning(exec))) return;
  const defaults = await resolveBinary('defaults', { extraDirs: ['/usr/bin'] });
  const domain = 'com.apple.iphonesimulator', key = 'DetachOnAppQuit';
  const before = (await exec(defaults, ['read', domain, key], 5000).catch(() => '')).trim();
  try {
    await exec(defaults, ['write', domain, key, '-bool', 'true'], 5000);
    await exec(await resolveBinary('osascript', { extraDirs: ['/usr/bin'] }), ['-l', 'JavaScript', '-e', QUIT_SIMULATOR], 15000).catch(error => { throw toolFailure('DEVICE_CLOSE_FAILED', error, 'Simulador'); });
    const end = Date.now() + waitMs;
    while (await simulatorRunning(exec)) {
      requireCondition(Date.now() < end, 'DEVICE_CLOSE_FAILED');
      await delay(pollMs);
    }
  } finally {
    await exec(defaults, before ? ['write', domain, key, '-bool', before === '1' ? 'true' : 'false'] : ['delete', domain, key], 5000).catch(() => {});
  }
}

/** Runs adb against one device; the output comes back as text. */
export const adbRunner = (device, { exec = run } = {}) => {
  requireCondition(deviceId.test(device), 'DEVICE_ACTION_UNAVAILABLE');
  return async (args, timeout = 10000) => exec(await androidTool('adb'), ['-s', device, ...args], timeout);
};

/** Runs `xcrun simctl <verb> <this Simulator> ...args` (the device always goes right after the verb); the output comes back as text. */
export const simctlRunner = (device, { exec = run } = {}) => {
  requireCondition(deviceId.test(device) && !isPhysicalIos(device), 'DEVICE_ACTION_UNAVAILABLE');
  return async (verb, args, timeout = 30000) => exec(await xcrun(), ['simctl', verb, device, ...args], timeout);
};

/** Physical screen size in pixels; an override (`wm size 720x1600`) wins because it is what input uses. */
export function parseWmSize(output) {
  const sizes = [...output.matchAll(/(Physical|Override) size:\s*(\d+)x(\d+)/g)].map(([, kind, width, height]) => ({ kind, width: Number(width), height: Number(height) }));
  const size = sizes.find(item => item.kind === 'Override') ?? sizes[0];
  requireCondition(size, 'SCREENSHOT_FAILED');
  return { width: size.width, height: size.height };
}

/**
 * Live Android screen for the Runner window: H.264 (Annex B) from `screenrecord`, which only sends frames
 * when the screen changes; it is restarted when its 3-minute limit ends. iPhone and Simulator stream through WebDriverAgent.
 * `emit` receives { kind: 'meta'|'h264'|'end', ... }; the returned stop() is idempotent.
 */
export async function startScreenStream(platform, device, emit) {
  requireCondition(platform === 'android' && deviceId.test(device), 'SCREENSHOT_FAILED');
  let stopped = false; let child = null;
  const adb = await androidTool('adb');
  const size = parseWmSize(await run(adb, ['-s', device, 'shell', 'wm', 'size'], 5000));
  // Encoders reject odd sizes; above 1080 px wide the stream costs more than the panel shows.
  const scale = Math.min(1, 1080 / size.width);
  const even = value => Math.max(2, Math.round(value * scale / 2) * 2);
  const video = { width: even(size.width), height: even(size.height) };
  emit({ kind: 'meta', width: size.width, height: size.height, video, codec: 'h264', interactive: true });
  let failures = 0;
  const spawnRecorder = () => {
    if (stopped) return;
    const started = Date.now();
    child = spawn(adb, ['-s', device, 'exec-out', 'screenrecord', '--output-format=h264', '--bit-rate', '4000000',
      '--size', `${video.width}x${video.height}`, '-'], { shell: false, stdio: ['ignore', 'pipe', 'ignore'] });
    child.stdout.on('data', data => emit({ kind: 'h264', data }));
    child.once('error', () => {});
    child.once('close', () => {
      if (stopped) return;
      // A recorder that dies at once (device gone, encoder busy) must not respawn forever.
      failures = Date.now() - started < 3000 ? failures + 1 : 0;
      if (failures >= 3) { stopped = true; emit({ kind: 'end', reason: 'SCREEN_STREAM_FAILED' }); return; }
      setTimeout(spawnRecorder, 50);
    });
  };
  spawnRecorder();
  return { stop() { stopped = true; child?.kill(); } };
}

const RECORD_PART_SECONDS = 170;

/**
 * Video of the device screen. Android's `screenrecord` stops after 3 minutes, so it records in parts and
 * stop() pulls them and joins them with ffmpeg when it exists; without ffmpeg the parts are returned as they are.
 * The Simulator records straight to `file`. stop() resolves with the files written (empty when nothing was recorded).
 */
export async function startRecording(platform, device, file) {
  requireCondition(deviceId.test(device) && !isPhysicalIos(device), 'CAPTURE_UNSUPPORTED');
  if (platform === 'ios') {
    const child = spawn(await xcrun(), ['simctl', 'io', device, 'recordVideo', '--codec=h264', '--force', file], { shell: false, stdio: 'ignore' });
    const closed = new Promise(resolve => { child.once('close', resolve); child.once('error', resolve); });
    return { async stop() {
      // SIGINT lets simctl finish the mp4 container; a kill would leave it unreadable.
      child.kill('SIGINT');
      await Promise.race([closed, delay(15000).then(() => child.kill())]);
      return await readFile(file).then(() => [file], () => []);
    } };
  }
  const adb = await androidTool('adb');
  const stamp = Date.now();
  const remote = index => `/sdcard/mr-rec-${stamp}-${index}.mp4`;
  let stopped = false, child = null, parts = 0, failures = 0, running = Promise.resolve();
  const spawnPart = () => {
    if (stopped) return;
    const started = Date.now();
    const index = ++parts;
    child = spawn(adb, ['-s', device, 'shell', 'screenrecord', '--time-limit', String(RECORD_PART_SECONDS), '--bit-rate', '6000000', remote(index)], { shell: false, stdio: 'ignore' });
    running = new Promise(resolve => {
      child.once('error', resolve);
      child.once('close', () => {
        resolve();
        if (stopped) return;
        failures = Date.now() - started < 3000 ? failures + 1 : 0;
        if (failures < 3) spawnPart();
      });
    });
  };
  spawnPart();
  return { async stop() {
    stopped = true;
    await run(adb, ['-s', device, 'shell', 'pkill', '-2', 'screenrecord'], 5000).catch(() => {});
    await Promise.race([running, delay(15000).then(() => child?.kill())]);
    const pulled = [];
    for (let index = 1; index <= parts; index += 1) {
      const local = parts === 1 ? file : file.replace(/\.mp4$/, `-p${index}.mp4`);
      try { await run(adb, ['-s', device, 'pull', remote(index), local], 60000); pulled.push(local); } catch { /* a part that never started has nothing to pull */ }
      await run(adb, ['-s', device, 'shell', 'rm', '-f', remote(index)], 5000).catch(() => {});
    }
    if (pulled.length < 2) return pulled;
    const ffmpeg = await resolveBinary('ffmpeg').catch(() => null);
    if (!ffmpeg) return pulled;
    const list = `${file}.parts.txt`;
    try {
      await writeFile(list, pulled.map(part => `file '${part.replace(/'/g, "'\\''")}'`).join('\n'), { mode: 0o600 });
      await run(ffmpeg, ['-y', '-f', 'concat', '-safe', '0', '-i', list, '-c', 'copy', file], 120000);
      await Promise.all(pulled.map(part => rm(part, { force: true })));
      return [file];
    } catch { return pulled; } finally { await rm(list, { force: true }); }
  } };
}
