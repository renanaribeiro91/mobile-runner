// @ts-check
import { spawn } from '../execution/child/child.mjs';
import { setTimeout as delay } from 'node:timers/promises';
import { resolveBinary } from '../execution/binary/resolve-binary.mjs';

export async function killTree(pid) {
  if (!Number.isSafeInteger(pid) || pid <= 1) throw new TypeError('Invalid process group');
  if (process.platform === 'win32') {
    const binary = await resolveBinary('taskkill');
    await new Promise((resolve, reject) => {
      const child = spawn(binary, ['/PID', String(pid), '/T', '/F'], { shell: false, stdio: 'ignore' });
      child.once('error', reject); child.once('close', code => code === 0 ? resolve() : reject(new Error('PROCESS_STOP_FAILED')));
    });
    return;
  }
  // macOS answers EPERM, not ESRCH, once only the unreaped zombie leader of our own group remains.
  const gone = error => error.code === 'ESRCH' || (process.platform === 'darwin' && error.code === 'EPERM');
  try { process.kill(-pid, 'SIGTERM'); } catch (error) { if (gone(error)) return; throw error; }
  const deadline = Date.now() + 3000;
  while (Date.now() < deadline) {
    try { process.kill(-pid, 0); } catch (error) { if (gone(error)) return; throw error; }
    await delay(50);
  }
  try { process.kill(-pid, 'SIGKILL'); } catch (error) { if (!gone(error)) throw error; }
}
