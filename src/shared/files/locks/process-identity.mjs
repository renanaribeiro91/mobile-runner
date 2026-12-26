// @ts-check
import { exec } from '../../process/execution/child/child.mjs';
import { readFile } from 'node:fs/promises';
import { resolveBinary } from '../../process/execution/binary/resolve-binary.mjs';
import { POWERSHELL_TIMEOUT_MS } from './process-identity.constants.mjs';
import { busy } from './lock-file.mjs';

const run = async (name, args, options) => exec(await resolveBinary(name), args, options);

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
