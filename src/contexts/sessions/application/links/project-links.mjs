import path from 'node:path';
import { RunnerError, requireCondition } from '../../../../shared/domain/errors/errors.mjs';
import { findRepository, forSourceMode, listRepositories } from '../../../projects/application/registration/catalog.mjs';
import { parseProjectContract } from '../../../projects/application/contract/reading/project-contract.mjs';
import { requirements } from '../../../projects/application/contract/reading/contract-fields.mjs';
import { PROJECT_CONTRACT_FILE } from '../../../projects/application/contract/reading/project-contract.constants.mjs';
import { readContractText } from '../../../projects/application/contract/reading/revision-files.mjs';
import { configuredCells } from '../../../projects/domain/run/project-run.mjs';
import { readProjectFile } from '../../../projects/infrastructure/contracts/project-file.mjs';
import { readHead, readRef } from '../../../source/infrastructure/git/working-copy/git-checkout-state.mjs';
import { listSessions } from '../store/session-store.mjs';
import { withLinkUsers } from './session-links.mjs';
import { isRunning } from '../../../../shared/domain/sessions/states/session-states.mjs';
import { COMMIT_SHA } from '../../../../shared/domain/values/state/digests.constants.mjs';
import { versionOf, sameVersion } from './link-version.mjs';

/** The live session of a project that serves an address in the given version (any version when none is given); never a stopped one. */
export async function runningProvider(root, repositoryId, version) {
  return runningIn(await listSessions(root), repositoryId, version);
}

const liveOf = (sessions, repositoryId) => sessions.filter(session => session.repositoryId === repositoryId && isRunning(session) && typeof session.remoteUrl === 'string');
const runningIn = (sessions, repositoryId, version) => liveOf(sessions, repositoryId).find(session => !version || sameVersion(versionOf(session), version));

/**
 * Registered projects other than the consumer whose local contract provides a name the consumer requires, each with
 * the requires item it serves, the one web environment it would start in (null when it has none or several) and the
 * session already running it in the chosen version, if any, and every live session of the project. Nothing needs to be running. The contract is the one
 * of the version chosen for that project (`versions`: repositoryId to link intent), the working folder by default.
 */
export async function providersFor(root, consumerId, document, versions = new Map()) {
  const wanted = requirements(document);
  if (!wanted.length) return [];
  const providers = [];
  const registered = await listRepositories(root);
  const sessions = await listSessions(root);
  const withUsers = withLinkUsers(sessions);
  for (const repository of registered) {
    if (repository.id === consumerId) continue;
    const local = forSourceMode(repository, 'local');
    const version = versions.get(repository.id);
    const name = path.posix.join(repository.manifest.packageRoot ?? '.', PROJECT_CONTRACT_FILE);
    let contract;
    try {
      contract = parseProjectContract(version?.sourceMode === 'ref'
        ? await readContractText(local.checkoutPath, { mode: 'ref', ...await readRef(local.checkoutPath, version.ref) }, repository.manifest.packageRoot ?? '.')
        : await readProjectFile(local.checkoutPath, name));
    }
    catch { continue; /* a project whose contract cannot be read offers nothing */ }
    const matches = wanted.filter(item => item.name === contract?.provides?.name);
    if (matches.length !== 1) continue;
    const cells = configuredCells(contract).filter(cell => cell.platform === 'web');
    providers.push({ repository, input: matches[0], provides: contract.provides, web: cells.length === 1 ? cells[0] : null,
      running: runningIn(sessions, repository.id, version),
      live: liveOf(withUsers, repository.id).map(session => ({ ...session, users: (session.usedBy ?? []).map(user => registered.find(item => item.id === user.repositoryId)?.manifest.displayName ?? user.repositoryId) })) });
  }
  return providers;
}

/** Every marked project, bound to its own requires item; a project that cannot serve this app, or has no single web environment, is refused. */
export async function resolveLinks(root, document, links, consumerId) {
  // A ref that vanished since the plan is a failure of that project, named, not a contract that "does not match".
  for (const link of links.filter(item => item.sourceMode === 'ref')) {
    const registered = await findRepository(root, link.repositoryId, { optional: true });
    if (registered) await readRef(forSourceMode(registered, 'local').checkoutPath, link.ref).catch(() => { throw new RunnerError('LINKED_PROVIDER_FAILED', { provider: registered.manifest.displayName, reason: `a versão ${link.ref} não existe mais.` }); });
  }
  const offered = links.length ? await providersFor(root, consumerId, document, new Map(links.map(link => [link.repositoryId, link]))) : [];
  for (const link of links) if (!offered.some(item => item.repository.id === link.repositoryId)) throw new RunnerError('REMOTE_LINK_UNVERIFIED', await linkRefusal(root, link));
  const providers = links.map(link => {
    const provider = offered.find(item => item.repository.id === link.repositoryId);
    requireCondition(provider.web, 'REMOTE_LINK_PROVIDER_ENVIRONMENT', { provider: provider.repository.manifest.displayName });
    return { ...provider, version: { sourceMode: link.sourceMode, ...(link.ref ? { ref: link.ref } : {}) } };
  });
  requireCondition(new Set(providers.map(provider => provider.input.name)).size === providers.length, 'REMOTE_LINK_DUPLICATE');
  return providers;
}

/** Why a marked project cannot serve this app, in the person's words: which project, which version, what it lacks. */
async function linkRefusal(root, link) {
  const registered = await findRepository(root, link.repositoryId, { optional: true });
  if (!registered) return { reason: 'o projeto escolhido não está mais cadastrado.' };
  const version = link.sourceMode === 'ref' ? `a versão ${link.ref}` : 'a pasta do projeto';
  const contract = await contractOfSelection(forSourceMode(registered, 'local'), link).catch(() => undefined);
  if (contract === undefined) return { provider: registered.manifest.displayName, reason: `não foi possível ler a configuração do Runner em ${version}.` };
  return { provider: registered.manifest.displayName, reason: contract ? `${version} não oferece nada que este app use.` : `${version} não tem a configuração do Runner.` };
}

/** The contract of the version a selection means, read the way Plan and Start read it; null when the version has none. */
export async function contractOfSelection(repository, selection) {
  const mode = selection.sourceMode ?? 'local';
  // Only the commit and the contract text are needed here: no working-tree status and no branch reconciliation.
  const source = { mode, ...(mode === 'ref' ? await readRef(repository.checkoutPath, selection.ref) : await readHead(repository.checkoutPath)) };
  if (!COMMIT_SHA.test(source.sha)) return null;
  return parseProjectContract(await readContractText(source.root ?? repository.checkoutPath, source, repository.manifest.packageRoot ?? '.'));
}
