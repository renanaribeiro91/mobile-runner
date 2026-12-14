// @ts-check
import { execFile } from './process/child.mjs';
import { randomUUID } from 'node:crypto';
import { link, lstat, mkdir, open, readFile, unlink } from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import { dataDir } from './paths.mjs';
import { ownedPath } from './security/paths.mjs';
import { resolveBinary } from './process/resolve-binary.mjs';
import { RunnerError } from '../domain/errors.mjs';

const exec = promisify(execFile);
const run = async (name, args, options) => exec(await resolveBinary(name), args, options);
// A cold PowerShell on a slow corporate machine takes well over 3 s to start.
const POWERSHELL_TIMEOUT_MS = 20000;
const busy = () => new RunnerError('RUNNER_BUSY');

async function processStart(pid, platform, execute) {
  if (platform === 'linux') {
    const [stat, boot] = await Promise.all([
      readFile(`/proc/${pid}/stat`, 'utf8'),
      readFile('/proc/sys/kernel/random/boot_id', 'utf8'),
    ]);
    const fields = stat.slice(stat.lastIndexOf(')') + 2).trim().split(/\s+/);
    if (!/^\d+$/.test(fields[19] ?? '')) throw busy();
    return `${boot.trim()}:${fields[19]}`;
  }
  if (platform === 'darwin') {
    const { stdout } = await execute('ps', ['-p', String(pid), '-o', 'lstart='], {
      env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' }, timeout: 3000,
    });
    if (!stdout.trim()) throw busy();
    return new Date(`${stdout.trim()} UTC`).toISOString();
  }
  if (platform === 'win32') {
    const { stdout } = await execute('powershell', [
      '-NoProfile', '-NonInteractive', '-Command',
      `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().ToString('o')`,
    ], { timeout: POWERSHELL_TIMEOUT_MS });
    if (!stdout.trim()) throw busy();
    return stdout.trim();
  }
  throw busy();
}

export async function processIdentity(pid, { platform = process.platform, execute = run } = {}) {
  try { process.kill(pid, 0); }
  catch (error) { if (error.code === 'ESRCH') return null; if (error.code !== 'EPERM') throw error; }
  try { return await processStart(pid, platform, execute); }
  catch (probeError) {
    // The Runner is running by definition: a failed probe of itself is retried (the warm shell answers) and never reported as another instance.
    if (pid === process.pid) return processStart(pid, platform, execute).catch(() => { throw probeError; });
    // Failed identity probes never authorize reclaiming a still-running process.
    try { process.kill(pid, 0); }
    catch (error) { if (error.code === 'ESRCH') return null; if (error.code !== 'EPERM') throw error; }
    throw busy();
  }
}

function sameFile(a, b) {
  return a.dev === b.dev && a.ino === b.ino && a.isFile() && b.isFile() && a.nlink === 1 && b.nlink === 1;
}

async function inspect(file) {
  let stat;
  try { stat = await lstat(file); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  if (stat.isSymbolicLink()) throw new RunnerError('PATH_ESCAPE');
  if (!stat.isFile() || stat.nlink !== 1 || stat.size > 1024) throw busy();
  let raw;
  try { raw = await readFile(file, 'utf8'); }
  catch (error) { if (error.code === 'ENOENT') return null; throw error; }
  let entry;
  try { entry = JSON.parse(raw); } catch { throw busy(); }
  if (!Number.isSafeInteger(entry?.pid) || entry.pid <= 0 || typeof entry.startedAt !== 'string' || !entry.startedAt) throw busy();
  return { stat, raw, entry };
}

async function removeOwned(file, receipt) {
  const current = await inspect(file);
  if (!current) return;
  if (!sameFile(receipt.stat, current.stat) || current.raw !== receipt.raw) throw busy();
  await unlink(file);
}

async function publish(root, filename, entry) {
  // The basename is internal and fixed. Validate the root through the temporary
  // path; ownedPath on a published lock would reject its transient second link.
  const target = path.join(root, filename);
  const temporary = await ownedPath(root, `runner-${randomUUID()}.tmp`);
  const raw = JSON.stringify(entry);
  const handle = await open(temporary, 'wx', 0o600);
  let stat;
  try {
    await handle.writeFile(raw);
    await handle.sync();
    stat = await handle.stat();
    await link(temporary, target); // A contender never observes a partially written lock.
  } finally {
    await handle.close();
    await unlink(temporary);
  }
  return { stat: { ...stat, isFile: () => true }, raw };
}

async function reclaim(file) {
  const found = await inspect(file);
  if (!found) return;
  const current = await processIdentity(found.entry.pid);
  if (current !== null && current === found.entry.startedAt) throw busy();
  // Recheck the inode and contents: a newly acquired lock is never considered stale.
  await removeOwned(file, found);
}

export async function acquireRunnerLock(root = dataDir) {
  await mkdir(root, { recursive: true, mode: 0o700 });
  const file = path.join(root, 'runner.lock');
  const guard = path.join(root, 'runner.lock.recovery');
  const entry = { pid: process.pid, startedAt: await processIdentity(process.pid) };
  if (!entry.startedAt) throw busy();
  let receipt;
  try { receipt = await publish(root, 'runner.lock', entry); }
  catch (error) {
    if (error.code !== 'EEXIST') throw error;
    let recovery;
    try { recovery = await publish(root, 'runner.lock.recovery', entry); }
    catch (guardError) {
      if (guardError.code !== 'EEXIST') throw guardError;
      // A crashed reclaimer must not permanently block later recovery.
      await reclaim(guard);
      try { recovery = await publish(root, 'runner.lock.recovery', entry); }
      catch (retryError) { if (retryError.code === 'EEXIST') throw busy(); throw retryError; }
    }
    try {
      await reclaim(file);
      try { receipt = await publish(root, 'runner.lock', entry); }
      catch (retryError) { if (retryError.code === 'EEXIST') throw busy(); throw retryError; }
    } finally { await removeOwned(guard, recovery); }
  }
  let released;
  return {
    pid: entry.pid,
    startedAt: entry.startedAt,
    release() { return released ??= removeOwned(file, receipt); },
  };
}
