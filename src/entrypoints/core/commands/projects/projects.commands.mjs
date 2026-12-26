import { createHash } from 'node:crypto';
import { findRepository, listRepositories, removeRepository } from '../../../../contexts/projects/application/registration/catalog.mjs';
import { draftProjectContract } from '../../../../contexts/projects/application/contract/draft/draft-project-contract.mjs';
import { inspectRepositoryPath } from '../../../../contexts/projects/application/registration/inspect-projects.mjs';
import { addRepository } from '../../../../contexts/projects/application/registration/register-project.mjs';
import { dataDir } from '../../../../shared/files/paths/paths.mjs';

/** The registered projects, their file and their branches. */
export const projectsCommands = core => ({
  'catalog.list': () => listRepositories(undefined, { withBroken: true }),
  'projects.inspect': payload => inspectRepositoryPath(payload.path, payload.ref ?? 'HEAD'),
  'projects.draft': payload => draftProjectContract(payload.path, { app: payload.app }),
  'session.options': async payload => { await core.projects.watchProject(payload.repositoryId); return (await import('../../../../contexts/sessions/application/start/session-options.mjs')).sessionOptions(dataDir, payload); },
  'session.linkable': async payload => (await import('../../../../contexts/sessions/application/links/linkable-projects.mjs')).linkableProjects(dataDir, payload),
  'catalog.add': async payload => {
    const added = await addRepository(payload.path, dataDir, payload.app);
    core.window.emit('catalog.changed', { repositoryId: added.id });
    return added;
  },
  'catalog.remove': async (payload, { by }) => {
    if (by === 'agent') core.window.actionApprovals.require(`remove_project:${payload.id}`, payload.confirm, { op: 'remove_project', project: await core.projects.projectName(payload.id) });
    core.projects.projectWatch.remove(payload.id);
    const result = await removeRepository(payload.id);
    core.known.forget(payload.id);
    if (result.removed) core.window.emit('catalog.changed', { repositoryId: payload.id });
    return result;
  },
  'contract.read': async payload => { await core.projects.watchProject(payload.repositoryId); return (await import('../../../../contexts/projects/application/contract/reading/contract-file.mjs')).readProjectContract(payload); },
  'contract.save': async (payload, { by }) => {
    if (by === 'agent') core.window.actionApprovals.require(`save_contract:${payload.repositoryId}:${createHash('sha256').update(JSON.stringify(payload.contract)).digest('hex')}`, payload.confirm, { op: 'save_contract', project: await core.projects.projectName(payload.repositoryId) });
    return (await import('../../../../contexts/projects/application/contract/reading/contract-file.mjs')).saveProjectContract(payload);
  },
  'screens.known': payload => core.known.read(payload.repositoryId),
  'screens.change': payload => core.known.change(payload),
  'code.find': async payload => (await import('../../../../contexts/sessions/application/view/code-of-session.mjs')).findCodeFor(payload, { root: dataDir }),
  'git.branches': async payload => {
    const { checkoutPath } = await findRepository(dataDir, payload.repositoryId);
    await core.projects.watchProject(payload.repositoryId);
    const { findCommit, listGitRefs } = await import('../../../../contexts/source/infrastructure/git/sources/git-refs.mjs');
    const { resolveBranchSource } = await import('../../../../contexts/source/infrastructure/git/sources/git-sources.mjs');
    // The version a Branch session would run, resolved as the plan does (the remote is asked first), so the screen shows that commit and not a stale local reference.
    if (payload.resolve) {
      const { lastCommit, unpushed, offline } = await resolveBranchSource(payload.repositoryId, checkoutPath, payload.resolve, { fetch: true });
      return { resolved: { ...lastCommit, unpushed, offline } };
    }
    return payload.find ? { commit: await findCommit(checkoutPath, payload.find) } : await listGitRefs(checkoutPath);
  },
});
