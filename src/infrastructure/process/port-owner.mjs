// @ts-check
import { execFile } from './child.mjs';
import { promisify } from 'node:util';
import path from 'node:path';
import { resolveBinary } from './resolve-binary.mjs';

const exec = promisify(execFile);
const options = { timeout: 5000, maxBuffer: 256 * 1024, shell: false };

// lsof exits 1 when nothing matches; that is an answer, not a failure.
async function lsof(args) {
  try { return (await exec(await resolveBinary('lsof'), args, options)).stdout; }
  catch (error) { if (error.code === 1) return ''; throw error; }
}

/** Process groups listening on a loopback port, with each listener's cwd. Unix only. */
export async function portListeners(port) {
  const pids = (await lsof(['-nP', '-t', `-iTCP:${port}`, '-sTCP:LISTEN'])).split('\n').filter(Boolean).map(Number);
  const result = [];
  for (const pid of new Set(pids)) {
    const cwd = /^n(.+)$/m.exec(await lsof(['-a', '-p', String(pid), '-d', 'cwd', '-Fn']))?.[1];
    const pgid = Number((await exec(await resolveBinary('ps'), ['-o', 'pgid=', '-p', String(pid)], options)
      .catch(() => ({ stdout: '' }))).stdout.trim());
    if (cwd && Number.isSafeInteger(pgid) && pgid > 1) result.push({ pid, pgid, cwd });
  }
  return result;
}

/** Who listens on the port, for people and to match against Runner sessions; null when it cannot be told (Windows, no permission). */
export async function portOwner(port) {
  try {
    const [listener] = await portListeners(port);
    if (!listener) return null;
    const command = (await exec(await resolveBinary('ps'), ['-o', 'comm=', '-p', String(listener.pid)], options)).stdout.trim();
    return { pid: listener.pid, pgid: listener.pgid, name: path.basename(command).replace(/[^\w.@+ -]/g, '') || 'outro programa' };
  } catch { return null; }
}
