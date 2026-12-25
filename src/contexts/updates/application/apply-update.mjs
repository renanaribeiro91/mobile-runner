// @ts-check
import { readFile, rename, rm, stat } from '../../../shared/files/raw-fs.mjs';
import path from 'node:path';
import { RunnerError } from '../../../shared/domain/errors/errors.mjs';
import { dataDir } from '../../../shared/files/paths.mjs';
import { discard, move, unlist } from '../infrastructure/app-bundle.mjs';
import { writeInstall } from '../infrastructure/install-record.mjs';

let applying = false;
/** Whether an update is swapping the installed app now. */
export const isApplying = () => applying;

// Every step is a rename inside the app's own folder (one volume): the target is either the old or the new bundle, and
// a failure on the last rename puts the old bundle back. Only bringing the prepared bundle in may copy across volumes.
async function swapIn({ install, incoming }) {
  const target = install.appPath;
  const beside = suffix => path.join(path.dirname(target), `.${path.basename(target)}.${suffix}`);
  const staged = beside('incoming'), parked = beside('swap');
  await discard(staged);
  await move(incoming, staged);
  await discard(parked);
  await rename(target, parked);
  try { await rename(staged, target); }
  catch (error) { await rename(parked, target); throw new RunnerError('UPDATE_APPLY_FAILED', { reason: error.code }); }
  void unlist(await discard(parked));
}

const applyFailed = error => { throw error instanceof RunnerError ? error : new RunnerError('UPDATE_APPLY_FAILED', { reason: error?.code }); };

/** Replaces the installed app with a prepared one; refuses while a session runs. */
export async function applyUpdate({ preparedApp, install, running = false, root = dataDir }) {
  if (running) throw new RunnerError('UPDATE_SESSION_RUNNING');
  if (!install?.appPath) throw new RunnerError('UPDATE_NOT_INSTALLED');
  if (!preparedApp) throw new RunnerError('UPDATE_NOT_PREPARED');
  const prepared = JSON.parse(await readFile(path.join(path.dirname(preparedApp), 'prepared.json'), 'utf8').catch(() => '{}'));
  if (prepared.app !== preparedApp || !(await stat(preparedApp).catch(() => null))?.isDirectory()) throw new RunnerError('UPDATE_NOT_PREPARED');
  applying = true;
  try { await swapIn({ install, incoming: preparedApp }).catch(applyFailed); }
  finally { applying = false; }
  const { previousVersion: _kept, ...current } = install;
  const next = { ...current, installedVersion: prepared.version, installedAt: new Date().toISOString() };
  await writeInstall(root, next);
  await rm(path.dirname(preparedApp), { recursive: true, force: true }).catch(() => {});
  return { installedVersion: next.installedVersion, appPath: install.appPath };
}
