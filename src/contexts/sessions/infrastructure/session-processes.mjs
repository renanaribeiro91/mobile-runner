// @ts-check
import { exec } from '../../../shared/process/execution/child/child.mjs';
import { readdir, readFile, readlink } from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { processIdentity } from '../../../shared/files/locks/process-identity.mjs';
import { killTree } from '../../../shared/process/termination/kill-tree.mjs';

const validPid = pid => Number.isSafeInteger(pid) && pid > 1;

/**
 * What is left of the processes a session recorded, the same way on macOS, Linux and Windows: each pid counts only while it still has the
 * start time recorded (a recycled pid is another program), and, where process groups exist, an emptied leader's group is probed too.
 * Resolves `GONE`, `ALIVE` or `UNKNOWN`; never signals anything.
 * @param {any} owner
 * @param {{ identity?: (pid: number) => Promise<string | null>, probeGroup?: (pid: number) => void, platform?: string }} [deps]
 */
export async function probeProcesses(owner, { identity = processIdentity, probeGroup = pid => process.kill(-pid, 0), platform = process.platform } = {}) {
  if (!ownerIdentified(owner)) return 'UNKNOWN';
  try {
    const [child, guardian] = await Promise.all([owner.pid ? identity(owner.pid) : null, identity(owner.guardianPid)]);
    if ((owner.pid && child === owner.startedAt) || guardian === owner.guardianStartedAt) return 'ALIVE';
    if (!owner.pid) return 'GONE';
    // A pid taken by another program means the old group is empty: its id cannot be reused while a member is left.
    if (child || platform === 'win32') return 'GONE';
    try { probeGroup(owner.pid); return 'ALIVE'; }
    catch (error) {
      if (error.code === 'ESRCH' || (platform === 'darwin' && error.code === 'EPERM')) return 'GONE';
      return 'UNKNOWN';
    }
  } catch { return 'UNKNOWN'; }
}

/** The supervisor is recorded as soon as it is spawned (pid and start time); the server it starts joins that record when it announces itself. */
export const ownerIdentified = (/** @type {any} */ owner) => Boolean(owner) && validPid(owner.guardianPid) && Boolean(owner.guardianStartedAt) &&
  (owner.pid === undefined || (validPid(owner.pid) && owner.pid !== owner.guardianPid && Boolean(owner.startedAt)));

/** Stops what the record still identifies (terminating the supervisor takes its server's group with it); a recycled pid is never signalled. */
export async function stopProcesses(/** @type {any} */ owner, { identity = processIdentity, terminate = killTree, platform = process.platform, probeGroup = undefined, settleMs = 100 } = {}) {
  if (!ownerIdentified(owner)) return;
  const mine = async (pid, startedAt) => Boolean(startedAt) && await identity(pid).catch(() => null) === startedAt;
  if (owner.pid && await mine(owner.pid, owner.startedAt)) await terminate(owner.pid).catch(() => {});
  if (await mine(owner.guardianPid, owner.guardianStartedAt)) await terminate(owner.guardianPid).catch(() => {});
  for (let attempt = 0; attempt < 20 && await probeProcesses(owner, { identity, platform, ...(probeGroup ? { probeGroup } : {}) }) === 'ALIVE'; attempt++) await delay(settleMs);
}

/** True when nothing of the session runs: it never started processes of its own, or the recorded ones are gone. */
export async function processesGone(/** @type {any} */ state, deps) {
  if (state.ownsProcesses === false) return true;
  return await probeProcesses(state.processOwner, deps) === 'GONE';
}

const insideFolder = (text, folder) => text.includes(folder + '/') || text.includes(folder + '\\') || text.endsWith(folder);

/** Linux tells it itself, with neither ps nor lsof installed. Another user's process hides its folder, never its arguments. */
async function linuxProcessPlaces(procRoot = '/proc') {
  const pids = (await readdir(procRoot)).filter(name => /^\d+$/.test(name));
  const places = await Promise.all(pids.map(pid => Promise.all([
    readFile(path.join(procRoot, pid, 'cmdline'), 'utf8').then(text => text.replaceAll('\0', ' ').trim(), () => ''),
    readlink(path.join(procRoot, pid, 'cwd')).catch(() => ''),
  ])));
  return places.flat().filter(Boolean);
}

/** Command lines and working folders of every process, as `ps` and `lsof` (macOS), `/proc` (Linux) or the process table (Windows) report them. */
async function listProcessPlaces(platform) {
  if (platform === 'linux') return linuxProcessPlaces();
  const options = { maxBuffer: 64 * 1024 * 1024, timeout: 20000 };
  if (platform === 'win32') {
    const { stdout } = await exec('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { $_.CommandLine }'], options);
    return stdout.split(/\r?\n/);
  }
  const [commands, folders] = await Promise.all([exec('/bin/ps', ['-axww', '-o', 'command='], options), exec('/usr/sbin/lsof', ['-d', 'cwd', '-Fn'], options).catch(error => error.code === 1 ? { stdout: error.stdout ?? '' } : Promise.reject(error))]);
  return [...commands.stdout.split('\n'), ...folders.stdout.split('\n').filter(line => line.startsWith('n')).map(line => line.slice(1))];
}

/**
 * For a session that recorded no process identity: is anything running whose working folder or arguments are inside its folder?
 * Resolves `GONE`, `ALIVE` or `UNKNOWN` (the tools could not answer); never signals anything.
 * @param {string} folder
 * @param {{ list?: (platform: string) => Promise<string[]>, platform?: string }} [deps]
 */
export async function probeFolder(folder, { list = listProcessPlaces, platform = process.platform } = {}) {
  try { return (await list(platform)).some(line => insideFolder(line, folder)) ? 'ALIVE' : 'GONE'; }
  catch { return 'UNKNOWN'; }
}

/** A pid recorded without its supervisor still counts while it has the start time recorded. */
export const recordedPidAlive = async (/** @type {any} */ owner, identity = processIdentity) =>
  Boolean(owner?.pid && owner.startedAt) && await identity(owner.pid).catch(() => null) === owner.startedAt;
