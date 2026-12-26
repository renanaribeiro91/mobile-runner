import { RunnerError } from '../../domain/errors/errors.mjs';
import { processIdentity } from '../../files/locks/process-identity.mjs';
import { killTree } from './kill-tree.mjs';

/** Ends a process group the Runner started, only while its leader is still the same process. */
export async function killOwnedGroup(pid, startedAt) {
  if (startedAt && await processIdentity(pid) === startedAt) return killTree(pid);
  // A missing leader may have left descendants, but its PGID is no longer safe to signal.
  if (process.platform !== 'win32' && Number.isSafeInteger(pid) && pid > 1) {
    try { process.kill(-pid, 0); }
    catch (error) { if (error.code === 'ESRCH') return; }
  }
  throw new RunnerError('PROCESS_OWNERSHIP_UNVERIFIED');
}
