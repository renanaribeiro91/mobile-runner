import path from 'node:path';
import { findRepository, listRepositories, removeRepository } from '../../../contexts/projects/application/registration/catalog.mjs';
import { draftProjectContract } from '../../../contexts/projects/application/contract/draft/draft-project-contract.mjs';
import { inspectRepositoryPath } from '../../../contexts/projects/application/registration/inspect-projects.mjs';
import { addRepository } from '../../../contexts/projects/application/registration/register-project.mjs';
import { registerWorkingCopy } from '../../../contexts/projects/application/registration/working-copies.mjs';
import { listGitBranches } from '../../../contexts/source/infrastructure/git/sources/git-refs.mjs';
import { errorMessages } from '../../../shared/domain/errors/error-messages.mjs';
import { requireCondition } from '../../../shared/domain/errors/errors.mjs';
import { dataDir } from '../../../shared/files/paths/paths.mjs';
import { sourceRoots } from '../arguments/arguments.mjs';

/** What the command cannot do without. */
const needs = value => requireCondition(typeof value === 'string', 'ARGUMENT_INVALID');

/** The registered projects, their file and their branches. */
export const projectsCommands = {
  'repos.list': async () => ({ repositories: (await listRepositories(undefined, { withBroken: true })).map(item => item.problem ? { ...item, message: errorMessages[item.problem] } : item) }),
  'repos.add': async options => { needs(options.path); return addRepository(options.path, dataDir, options.app); },
  'repos.working-copy': async options => { needs(options.repo); return registerWorkingCopy(options.repo, dataDir, options.branch); },
  'repos.remove': async options => { needs(options.repo); return removeRepository(options.repo); },
  'repos.contract': async options => {
    requireCondition(typeof options.repo === 'string' && ['local', 'branch', undefined].includes(options.source), 'ARGUMENT_INVALID');
    const local = options.source === 'local';
    requireCondition(!local || options.ref === undefined, 'ARGUMENT_INVALID');
    const ref = local ? undefined : options.ref ?? (await findRepository(dataDir, options.repo))?.defaultBranch;
    return (await import('../../../contexts/projects/application/contract/reading/contract-file.mjs')).readProjectContract({ repositoryId: options.repo, sourceMode: local ? 'local' : 'ref', ...(ref ? { ref } : {}) });
  },
  'projects.inspect': options => inspectRepositoryPath(options.path, options.branch ?? 'HEAD'),
  'projects.draft': async options => { needs(options.path); return draftProjectContract(path.resolve(options.path)); },
  branches: async options => {
    const roots = sourceRoots(options);
    const ids = options.host ? [options.host] : Object.keys(roots);
    requireCondition(ids.every(id => roots[id]), 'UNSUPPORTED_PROFILE');
    const match = options.match ?? '';
    requireCondition(match.length <= 100, 'BRANCH_FILTER_INVALID');
    const limit = Number(options.limit ?? 20);
    requireCondition(Number.isInteger(limit) && limit >= 1 && limit <= 100, 'BRANCH_LIMIT_INVALID');
    const sources = [];
    for (const id of ids) {
      const result = await listGitBranches(id, roots[id]);
      const filter = branch => branch.toLowerCase().includes(match.toLowerCase());
      const local = result.local.filter(filter), cachedOrigin = result.cachedOrigin.filter(filter);
      sources.push({ ...result, local: local.slice(0, limit), cachedOrigin: cachedOrigin.slice(0, limit),
        totals: { local: local.length, cachedOrigin: cachedOrigin.length }, truncated: local.length > limit || cachedOrigin.length > limit });
    }
    return { status: 'INSPECTED', sources, note: 'CACHED_ORIGIN_BRANCHES_NOT_FETCHED' };
  },
};
