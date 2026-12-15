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

async function windowsOwnership(port, root, runCommand) {
  const listeners = [...new Set((await runCommand('netstat', ['-ano', '-p', 'tcp'])).split('\n')
    .map(line => NETSTAT_LISTENER.exec(line)).filter(found => found && Number(found[1]) === port).map(found => Number(found[2])))];
  if (listeners.every(pid => pid === root)) return { listeners, foreign: [] };
  const parents = new Map((await runCommand('powershell', WINDOWS_PROCESS_TABLE)).split('\n')
    .map(line => line.trim().split(' ').map(Number)).filter(pair => pair.length === 2 && pair.every(Number.isSafeInteger)));
  const descends = pid => { for (let hops = 0; pid && hops < 64; hops++, pid = parents.get(pid)) if (pid === root) return true; return false; };
  return { listeners, foreign: listeners.filter(pid => !descends(pid)) };
}

async function linuxOwnership(port, root, procRoot) {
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
  const foreign = [];
  for (const pid of listeners) {
    const stat = await readFile(path.join(procRoot, String(pid), 'stat'), 'utf8');
    if (Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[2]) !== root) foreign.push(pid);
  }
  return { listeners, foreign };
}

async function darwinOwnership(port, root, runCommand) {
  // lsof exits 1 when nothing listens yet: that is an empty answer, not a failure.
  const listeners = (await runCommand('lsof', ['-nP', '-a', `-iTCP:${port}`, '-sTCP:LISTEN', '-Fp']).catch(error => { if (error?.code === 1 && !error.stdout) return ''; throw error; })).split('\n')
    .filter(line => /^p[0-9]+$/.test(line)).map(line => Number(line.slice(1)));
  const foreign = [];
  for (const pid of listeners) if (Number((await runCommand('ps', ['-o', 'pgid=', '-p', String(pid)])).trim()) !== root) foreign.push(pid);
  return { listeners, foreign };
}

/** Who listens on a TCP port and which of them are not the process (group on Unix, tree on Windows) the Runner started. Linux needs neither lsof nor ps. */
export async function portOwnership(port, root, { platform = process.platform, runCommand = run, procRoot = '/proc' } = {}) {
  if (platform === 'win32') return windowsOwnership(port, root, runCommand);
  if (platform === 'linux') return linuxOwnership(port, root, procRoot);
  if (platform === 'darwin') return darwinOwnership(port, root, runCommand);
  throw new Error('PLATFORM_UNSUPPORTED');
}
