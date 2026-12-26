import path from 'node:path';
import { findRepository, listRepositories } from '../../../contexts/projects/application/registration/catalog.mjs';
import { PROJECT_CONTRACT_FILE } from '../../../contexts/projects/application/contract/reading/project-contract.constants.mjs';
import { createProjectWatch } from '../../../contexts/source/infrastructure/git/watch/project-watch.mjs';
import { dataDir } from '../../../shared/files/paths/paths.mjs';

/** The projects being watched and the name each one is shown by. */
export function createProjectServices(core) {
  // A checkout, pull or edit of the project file reaches the open screens at once: they read the project again on this event.
  const projectWatch = createProjectWatch({ notify: repositoryId => core.window.emit('project.changed', { repositoryId }) });
  const watchProject = async repositoryId => {
    if (!repositoryId || projectWatch.has(repositoryId)) return;
    const registered = await findRepository(dataDir, repositoryId, { optional: true }).catch(() => null);
    if (registered) await projectWatch.add(registered.id, registered.checkoutPath, path.join(registered.manifest?.packageRoot ?? '.', PROJECT_CONTRACT_FILE));
  };
  /** The name the window shows for a project, read without failing: a broken registration is still named, by its id. */
  const projectName = async id => (await listRepositories(dataDir, { withBroken: true }).catch(() => [])).find(entry => entry.id === id)?.manifest?.displayName ?? id;

  return { projectName, watchProject, projectWatch };
}
