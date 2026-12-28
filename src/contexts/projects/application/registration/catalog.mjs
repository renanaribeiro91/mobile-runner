// @ts-check
import { access, mkdir, readFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { holdsCleaning } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { ownedPath } from '../../../../shared/files/paths/owned-paths.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';
import { removeTree, rename } from '../../../../shared/files/content/raw-fs.mjs';
import { mutateCatalog, readCatalog } from '../../infrastructure/catalog/catalog-file.mjs';
import { loadRepositoryManifest } from '../../infrastructure/contracts/config-contracts.mjs';

/** Entries whose manifest no longer loads are skipped, or listed with `problem` when `withBroken` is set so they can be removed. */
const present = file => access(file).then(() => true, () => false);

/** Native projects that exist in the folder now: android/ and ios/ are often not versioned, so a registration made from the Git tree can miss them. */
async function nativeOnDisk(checkout, packageRoot) {
  const base = path.join(checkout, packageRoot ?? '.');
  const android = await Promise.all(['build.gradle', 'build.gradle.kts', 'settings.gradle', 'gradlew'].map(name => present(path.join(base, 'android', name)))).then(found => found.some(Boolean));
  let workspace = null;
  for (const folder of ['ios/App', 'ios']) {
    const names = await readdir(path.join(base, folder)).catch(() => []);
    const found = names.find(name => name.endsWith('.xcworkspace')) ?? names.find(name => name.endsWith('.xcodeproj'));
    if (found) { workspace = path.posix.join(folder, found); break; }
  }
  return { android, workspace };
}

export async function listRepositories(root = dataDir, { withBroken = false } = {}) {
  const result = /** @type {any[]} */ ([]);
  for (const repository of await readCatalog(root)) {
    try {
      const manifest = await loadRepositoryManifest(repository.id, root);
      if (repository.sourceGraph) {
        requireCondition((!manifest.inspectedSha || repository.sourceGraph.repository.sha === manifest.inspectedSha) &&
          repository.sourceGraph.repository.projects.some(project =>
            project.root === (manifest.packageRoot ?? '.') && project.apps.some(app =>
              app.name === manifest.angularProject && app.root === (manifest.projectRoot ?? '.'))), 'MANIFEST_INVALID');
      }
      const disk = await nativeOnDisk(repository.checkoutPath, manifest.packageRoot);
      const platforms = { ...manifest.platforms, ...(disk.android && !manifest.platforms?.android ? { android: { projectDir: 'android' } } : {}),
        ...(disk.workspace && !manifest.platforms?.ios ? { ios: { workspace: disk.workspace } } : {}) };
      result.push({ ...repository, manifest: { ...manifest, platforms } });
    } catch (error) {
      if (error.code !== 'MANIFEST_INVALID') throw error;
      if (withBroken) result.push({ id: repository.id, checkoutPath: repository.checkoutPath, problem: 'REGISTRATION_INVALID' });
    }
  }
  return result;
}

/**
 * The one lookup by id. An entry whose manifest no longer loads fails with its own code instead of looking unregistered;
 * an id that is not in the catalog fails with ADAPTER_NOT_INSTALLED, or returns undefined with `optional`.
 */
export async function findRepository(root, id, { optional = false } = {}) {
  const entry = (await listRepositories(root, { withBroken: true })).find(item => item.id === id);
  if (entry?.problem) throw new RunnerError(entry.problem);
  requireCondition(entry || optional, 'ADAPTER_NOT_INSTALLED');
  return entry;
}

/**
 * The repository as one source mode reads it. Only `local` (Live Reload) reads a registered working copy;
 * ref and origin selections always resolve against the consumer checkout, which owns the real refs.
 */
export function forSourceMode(repository, sourceMode) {
  return sourceMode === 'local' && repository.workingCopy ? { ...repository, checkoutPath: repository.workingCopy } : repository;
}

export async function removeRepository(id, root = dataDir) {
  return mutateCatalog(root, async entries => {
    const index = entries.findIndex(entry => entry.id === id);
    if (index < 0) return { id, removed: false };
    let sessions = [];
    try { sessions = await readdir(path.join(root, 'sessions')); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    for (const session of sessions) {
      let state;
      for (const name of ['state.json', 'session.json']) {
        try { state = JSON.parse(await readFile(await ownedPath(root, `sessions/${session}/${name}`, { existing: true }), 'utf8')); break; }
        catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
      if (!state) throw new RunnerError('RUNNER_BUSY');
      if (holdsCleaning({ ...state, state: state.state ?? state.status }) && (!state.repositoryId || state.repositoryId === id)) throw new RunnerError('RUNNER_BUSY');
    }
    const [removed] = entries.splice(index, 1);
    if (removed.workingCopy) await removeTree(await ownedPath(root, `working-copies/${id}`));
    // Registering the same checkout again starts clean; the old manifest stays aside as evidence of past sessions.
    await mkdir(await ownedPath(root, 'projects/.removidos'), { recursive: true, mode: 0o700 });
    try {
      await rename(await ownedPath(root, `projects/${id}`, { existing: true }), await ownedPath(root, `projects/.removidos/${id}-${new Date().toISOString().replace(/[:.]/g, '-')}`));
    } catch (error) { if (error.code !== 'ENOENT') throw error; }
    return { id, removed: true };
  });
}
