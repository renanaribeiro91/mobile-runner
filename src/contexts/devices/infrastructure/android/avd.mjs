import { existsSync } from 'node:fs';
import { readFile, readdir, rm } from 'node:fs/promises';
import { homedir } from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { requireCondition } from '../../../../shared/domain/errors.mjs';
import { execFile } from '../../../../shared/process/child.mjs';
import { resolveBinary } from '../../../../shared/process/resolve-binary.mjs';

const run = async (file, args, timeout = 30000) => (await promisify(execFile)(file, args, { timeout, maxBuffer: 8 * 1024 * 1024 })).stdout;
const LOCK = 'hardware-qemu.ini.lock';
const defaultAvdHome = () => process.env.ANDROID_AVD_HOME ?? path.join(process.env.ANDROID_USER_HOME ?? path.join(homedir(), '.android'), 'avd');

/** One value of an Android `.ini` file: `key=value` as Android Studio writes it, or `key = value` as other tools do. @param {string} text @param {string} key */
const iniValue = (text, key) => text.split(/\r?\n/).map(line => line.split('=')).find(([name, ...rest]) => rest.length && name.trim() === key)?.slice(1).join('=').trim();
const readText = (/** @type {string} */ file) => readFile(file, 'utf8').catch(() => '');
/** Where a virtual device lives: its pointer file can name a folder outside the AVD home. */
const avdFolder = async (/** @type {string} */ name, /** @type {string} */ avdHome) => iniValue(await readText(path.join(avdHome, `${name}.ini`)), 'path') || path.join(avdHome, `${name}.avd`);
const avdSetting = async (/** @type {string} */ name, /** @type {string} */ avdHome, /** @type {string} */ key) => iniValue(await readText(path.join(await avdFolder(name, avdHome), 'config.ini')), key);
const avdLock = async (/** @type {string} */ name, /** @type {string} */ avdHome) => path.join(await avdFolder(name, avdHome), LOCK);

/** The SDK that holds the system image of an AVD: the person's own one, or the one the Runner installed the emulator into. */
export async function avdImageSdk(name, sdks, avdHome = defaultAvdHome()) {
  const sysdir = await avdSetting(name, avdHome, 'image.sysdir.1');
  if (!sysdir) return null;
  return sdks.find(sdk => existsSync(path.join(sdk, sysdir))) ?? null;
}

export async function compatibleAvd(name, architecture, avdHome = defaultAvdHome()) {
  const abi = await avdSetting(name, avdHome, 'abi.type');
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

/** The process the emulator wrote in its lock (NaN without one). */
const lockPid = async (/** @type {string} */ lock) => Number.parseInt(await readText(lock), 10);
async function held(/** @type {string} */ lock, { isEmulator, platform }) {
  if (platform === 'win32') return existsSync(lock);
  const pid = await lockPid(lock);
  return Number.isInteger(pid) && await isEmulator(pid);
}

/** Whether an emulator holds this virtual device now, window or not: its lock names a live emulator process. */
export async function avdRunning(name, { avdHome = defaultAvdHome(), isEmulator = emulatorProcess, platform = process.platform } = {}) {
  const lock = await avdLock(name, avdHome);
  return held(lock, { isEmulator, platform });
}

/** A crashed emulator leaves its lock behind and the pid is reused later: the next boot then refuses to start with "same AVD" while nothing runs. */
export async function clearStaleAvdLock(name, { avdHome = defaultAvdHome(), isEmulator = emulatorProcess } = {}) {
  if (process.platform === 'win32') return false;
  const lock = await avdLock(name, avdHome);
  const pid = await lockPid(lock);
  if (!Number.isInteger(pid) || await isEmulator(pid)) return false;
  await rm(lock, { force: true });
  return true;
}

const RUNNER_AVD = /^mobile-runner-\d+$/;
/** The virtual devices the Runner created, never the person's own: each one's folder and pointer file, and whether an emulator holds it now. */
export async function runnerAvds({ avdHome = defaultAvdHome(), isEmulator = emulatorProcess, platform = process.platform } = {}) {
  const names = (await readdir(avdHome).catch(() => [])).filter(name => name.endsWith('.ini')).map(name => name.slice(0, -4)).filter(name => RUNNER_AVD.test(name));
  return Promise.all(names.map(async name => {
    const pointer = path.join(avdHome, `${name}.ini`), own = path.join(avdHome, `${name}.avd`);
    const written = iniValue(await readText(pointer), 'path');
    // A pointer edited to a folder outside the AVD home is not followed: only what sits in that home is removed.
    const folder = written && path.resolve(written).startsWith(path.resolve(avdHome) + path.sep) ? path.resolve(written) : own;
    const running = await held(path.join(folder, LOCK), { isEmulator, platform });
    return { name, paths: [folder, pointer], running };
  }));
}

/**
 * Whether the emulator that holds this virtual device runs without a window (how the Runner starts them: `-no-window` is a separate `-headless` program).
 * Where the process cannot be read it counts as without one, so the person is offered the restart rather than nothing.
 */
export async function avdHeadless(name, { avdHome = defaultAvdHome(), readArgs = emulatorCommandLine, platform = process.platform } = {}) {
  requireCondition(/^[A-Za-z0-9._-]+$/.test(name), 'DEVICE_UNREACHABLE');
  const lock = await avdLock(name, avdHome);
  const pid = await lockPid(lock);
  const args = platform === 'win32' || Number.isInteger(pid) ? await readArgs(pid, name, platform).catch(() => '') : '';
  return !args || /-headless|-no-window/.test(args);
}
