import { constants } from 'node:fs';
import { access, lstat, mkdtemp, open, rm, unlink } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { ownedPath } from '../../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../../shared/files/paths/paths.mjs';
import { rename } from '../../../../../shared/files/content/raw-fs.mjs';
import { exec } from '../../../../../shared/process/execution/child/child.mjs';
import { extractArchive } from '../../../../../shared/process/downloads/safe-extract.mjs';
import { toolFailure } from '../../../../../shared/process/failures/tool-failure.mjs';
import { selectNodeVersion } from '../../../domain/node-version.mjs';
import { caFile } from '../../environment/certificates/corporate-ca.mjs';
import { downloadNodeArchive } from './node-download.mjs';
import { nodeFiles, releaseName } from '../installed/node-files.mjs';
import { cachedIndex } from './node-index.mjs';

async function assertRuns({ nodePath, npmCliPath }, { version, platform, signal }) {
  await access(npmCliPath);
  await access(nodePath, platform === 'win32' ? constants.F_OK : constants.X_OK);
  // The first launch of a freshly extracted binary is scanned by macOS (about 2.4 s measured, 0.02 s after): wait for the answer, cancelling stays with the signal.
  const { stdout } = await exec(nodePath, ['--version'], { signal });
  requireCondition(stdout.trim() === `v${version}`, 'TOOLCHAIN_INSTALL_FAILED');
}

/** Puts the runtime in its final folder, once: two installs of the same version never overwrite each other. */
async function publishRuntime(runtimeDir, version, extracted) {
  const destination = await ownedPath(runtimeDir, `v${version}`), lock = await ownedPath(runtimeDir, `v${version}.lock`);
  const handle = await open(lock, 'wx', 0o600).catch(error => { throw error.code === 'EEXIST' ? new RunnerError('RUNNER_BUSY') : error; });
  try {
    const taken = await lstat(destination).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (taken) throw new RunnerError('RUNNER_BUSY');
    await rename(extracted, destination);
  } finally { await handle.close(); await unlink(lock); }
  return destination;
}

export async function installNodeRuntime(requested, options = {}) {
  const { runtimeDir = path.join(dataDir, 'runtimes'), platform = process.platform, arch = process.arch, signal, onProgress } = options;
  const corporateCaFile = options.corporateCaFile ?? await caFile();
  // A project may ask for a major or minor only: the newest published match is what gets installed.
  const version = /^\d+\.\d+\.\d+$/.test(requested) ? requested : selectNodeVersion(requested, await (options.indexProvider ?? cachedIndex)(runtimeDir, options.env ?? process.env, corporateCaFile));
  const downloaded = await downloadNodeArchive(version, { ...options, corporateCaFile });
  let temporary;
  try {
    const folder = releaseName(version, platform, arch);
    temporary = await mkdtemp(path.join(runtimeDir, 'extract-'));
    await extractArchive(downloaded.archivePath, temporary, { allowedName: name => name === folder || name.startsWith(`${folder}/`), onProgress, signal });
    const extracted = path.join(temporary, folder);
    await assertRuns(nodeFiles(extracted, platform), { version, platform, signal });
    const destination = await publishRuntime(runtimeDir, version, extracted);
    try { onProgress?.({ step: 'done' }); } catch { /* The runtime is already in place. */ }
    return { version, ...nodeFiles(destination, platform) };
  } catch (error) {
    throw toolFailure('TOOLCHAIN_INSTALL_FAILED', error, 'Instalar o Node');
  } finally {
    await unlink(downloaded.archivePath).catch(error => { if (error.code !== 'ENOENT') throw error; });
    if (temporary) await rm(temporary, { recursive: true, force: true });
  }
}
