// @ts-check
import { mkdir, rename, rm, writeFile } from '../../../shared/files/content/raw-fs.mjs';
import path from 'node:path';
import { RunnerError } from '../../../shared/domain/errors/errors.mjs';
import { dataDir } from '../../../shared/files/paths/paths.mjs';
import { parseVersion } from '../domain/versions.mjs';
import { unlist } from '../infrastructure/app-bundle.mjs';
import { buildApp } from '../infrastructure/build-app.mjs';
import { defaultGit, sourceOf } from '../infrastructure/update-tools.mjs';
import { DOWNLOAD_IDLE_MS } from '../infrastructure/updates.constants.mjs';

const preparing = new Set();

/**
 * Builds version `version` in <root>/updates/<version>/ from a clean clone of its tag.
 * The installed app is never touched here; a failure leaves the current version as it is.
 */
export async function prepareUpdate({ install, version, signal, onProgress, git = defaultGit, build = buildApp, root = dataDir }) {
  if (!install?.sourceDir) throw new RunnerError('UPDATE_NOT_INSTALLED');
  parseVersion(version);
  if (preparing.has(version)) throw new RunnerError('UPDATE_BUSY');
  preparing.add(version);
  const directory = path.join(root, 'updates', version);
  try {
    await rm(directory, { recursive: true, force: true });
    await mkdir(directory, { recursive: true, mode: 0o700 });
    onProgress?.({ step: 'download' });
    const tag = `v${version}`;
    await git(['-C', install.sourceDir, 'fetch', '--progress', '--no-tags', sourceOf(install), `+refs/tags/${tag}:refs/tags/${tag}`], { install, signal, idleMs: DOWNLOAD_IDLE_MS });
    const sourceDir = path.join(directory, 'source');
    await git(['clone', '--progress', '--depth', '1', '--branch', tag, '--', `file://${install.sourceDir}`, sourceDir], { install, signal, idleMs: DOWNLOAD_IDLE_MS });
    const app = await build({ sourceDir, install, signal, onProgress, logFile: path.join(directory, 'build.log') });
    const preparedApp = path.join(directory, path.basename(app));
    await unlist(app);
    await rename(app, preparedApp);
    await unlist(preparedApp);
    // The clone and node_modules are only build inputs: drop them so a prepared update costs one .app on disk.
    await rm(sourceDir, { recursive: true, force: true });
    await writeFile(path.join(directory, 'prepared.json'), `${JSON.stringify({ version, app: preparedApp, preparedAt: new Date().toISOString() }, null, 2)}\n`);
    onProgress?.({ step: 'ready' });
    return { version, preparedApp };
  } catch (error) {
    // Keep build.log for diagnosis; the half-built tree is useless.
    await rm(path.join(directory, 'source'), { recursive: true, force: true }).catch(() => {});
    if (signal?.aborted && !(error instanceof RunnerError)) throw new RunnerError('UPDATE_CANCELLED');
    throw error;
  } finally { preparing.delete(version); }
}
