// @ts-check
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { dataDir } from '../paths/paths.mjs';
import { busy, inspect, removeOwned, publish } from './lock-file.mjs';
import { processIdentity } from './process-identity.mjs';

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
