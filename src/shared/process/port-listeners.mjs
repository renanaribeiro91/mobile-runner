// @ts-check
import { execFile } from './child.mjs';
import { readdir, readFile, readlink } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { resolveBinary } from './resolve-binary.mjs';

const exec = promisify(execFile);
// A cold PowerShell on a slow corporate machine takes well over 3 s to start.
const COMMAND_TIMEOUT_MS = process.platform === 'win32' ? 20000 : 10000;
const run = async (name, args) => (await exec(await resolveBinary(name), args, { timeout: COMMAND_TIMEOUT_MS, maxBuffer: 1024 * 1024, shell: false })).stdout;

export const WINDOWS_PROCESS_TABLE = ['-NoProfile', '-NonInteractive', '-Command', 'Get-CimInstance Win32_Process | ForEach-Object { "$($_.ProcessId) $($_.ParentProcessId)" }'];

// The state column of netstat is translated by Windows; a listener is the row whose remote side is the wildcard.
const NETSTAT_LISTENER = /^\s*TCP\s+\S+:(\d+)\s+(?:0\.0\.0\.0:0|\[::\]:0)\s+\S+\s+(\d+)\s*$/;

async function windowsListeners(port, runCommand) {
  return [...new Set((await runCommand('netstat', ['-ano'])).split('\n')
    .map(line => NETSTAT_LISTENER.exec(line)).filter(found => found && Number(found[1]) === port).map(found => Number(found[2])))];
}

/** The process and everything that started it, nearest first: Windows has no process groups to ask. */
async function windowsLineage(runCommand) {
  const parents = new Map((await runCommand('powershell', WINDOWS_PROCESS_TABLE)).split('\n')
    .map(line => line.trim().split(' ').map(Number)).filter(pair => pair.length === 2 && pair.every(Number.isSafeInteger)));
  return pid => { const chain = []; for (; pid && chain.length < 64; pid = parents.get(pid)) chain.push(pid); return chain; };
}

async function windowsOwnership(port, root, runCommand) {
  const listeners = await windowsListeners(port, runCommand);
  if (listeners.every(pid => pid === root)) return { listeners, foreign: [] };
  const lineage = await windowsLineage(runCommand);
  return { listeners, foreign: listeners.filter(pid => !lineage(pid).includes(root)) };
}

async function linuxListeners(port, procRoot) {
  const wanted = `:${port.toString(16).toUpperCase().padStart(4, '0')}`;
  const inodes = new Set();
  for (const table of ['tcp', 'tcp6']) {
    const text = await readFile(path.join(procRoot, 'net', table), 'utf8').catch(() => '');
    for (const line of text.split('\n').slice(1)) {
      const field = line.trim().split(/\s+/);
      if (field[3] === '0A' && field[1]?.endsWith(wanted)) inodes.add(field[9]);
    }
  }
  const listeners = [];
  for (const entry of inodes.size ? await readdir(procRoot) : []) {
    if (!/^\d+$/.test(entry)) continue;
    const fds = path.join(procRoot, entry, 'fd');
    const links = await Promise.all(await readdir(fds).then(names => names.map(name => readlink(path.join(fds, name)).catch(() => '')), () => []));
    if (links.some(link => inodes.has(/^socket:\[(\d+)\]$/.exec(link)?.[1] ?? ''))) listeners.push(Number(entry));
  }
  return listeners;
}

async function linuxProcess(pid, procRoot) {
  const stat = await readFile(path.join(procRoot, String(pid), 'stat'), 'utf8');
  return { name: stat.slice(stat.indexOf('(') + 1, stat.lastIndexOf(')')), pgid: Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[2]) };
}

async function linuxOwnership(port, root, procRoot) {
  const listeners = await linuxListeners(port, procRoot), foreign = [];
  for (const pid of listeners) if ((await linuxProcess(pid, procRoot)).pgid !== root) foreign.push(pid);
  return { listeners, foreign };
}

async function darwinListeners(port, runCommand) {
  // lsof exits 1 when nothing listens yet: that is an empty answer, not a failure.
  return (await runCommand('lsof', ['-nP', '-a', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp']).catch(error => { if (error?.code === 1 && !error.stdout) return ''; throw error; })).split('\n')
    .filter(line => /^p[0-9]+$/.test(line)).map(line => Number(line.slice(1)));
}

const darwinGroup = async (pid, runCommand) => Number((await runCommand('ps', ['-o', 'pgid=', '-p', String(pid)])).trim());

async function darwinOwnership(port, root, runCommand) {
  const listeners = await darwinListeners(port, runCommand), foreign = [];
  for (const pid of listeners) if (await darwinGroup(pid, runCommand) !== root) foreign.push(pid);
  return { listeners, foreign };
}

/** Who listens on a TCP port and which of them are not the process (group on Unix, tree on Windows) the Runner started. Linux needs neither lsof nor ps. */
export async function portOwnership(port, root, { platform = process.platform, runCommand = run, procRoot = '/proc' } = {}) {
  if (platform === 'win32') return windowsOwnership(port, root, runCommand);
  if (platform === 'linux') return linuxOwnership(port, root, procRoot);
  if (platform === 'darwin') return darwinOwnership(port, root, runCommand);
  throw new Error('PLATFORM_UNSUPPORTED');
}

const OWNER = {
  async win32(port, runCommand) {
    const [pid] = await windowsListeners(port, runCommand);
    if (!pid) return null;
    const [name, starters] = await Promise.all([
      runCommand('tasklist', ['/FI', `PID eq ${pid}`, '/FO', 'CSV', '/NH']).then(text => /^\s*"([^"]+)"/.exec(text)?.[1] ?? '', () => ''),
      windowsLineage(runCommand).then(lineage => lineage(pid).slice(1), () => []),
    ]);
    return { pid, name, starters };
  },
  async linux(port, _runCommand, procRoot) {
    const [pid] = await linuxListeners(port, procRoot);
    if (!pid) return null;
    const { name, pgid } = await linuxProcess(pid, procRoot);
    return { pid, name, starters: [pgid] };
  },
  async darwin(port, runCommand) {
    const [pid] = await darwinListeners(port, runCommand);
    if (!pid) return null;
    const [name, pgid] = await Promise.all([runCommand('ps', ['-o', 'comm=', '-p', String(pid)]), darwinGroup(pid, runCommand)]);
    return { pid, name: path.basename(name.trim()), starters: [pgid] };
  },
};

/**
 * Who listens on the port, for people and to match against the Runner's own sessions: `starters` are the processes it came from (its group on Unix, the ones above it on Windows).
 * Null when nobody does or it cannot be told (no permission).
 * @param {number} port @returns {Promise<{ pid: number, name: string, starters: number[] } | null>}
 */
export async function portOwner(port, { platform = process.platform, runCommand = run, procRoot = '/proc' } = {}) {
  try {
    const owner = await OWNER[platform](port, runCommand, procRoot);
    return owner && { ...owner, name: owner.name.replace(/[^\w.@+ -]/g, '') || 'outro programa' };
  } catch { return null; }
}
