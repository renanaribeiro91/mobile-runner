import { findRepository, forSourceMode } from '../../../projects/application/registration/catalog.mjs';
import { requirements } from '../../../projects/application/contract/reading/contract-fields.mjs';
import { listGitRefs } from '../../../source/infrastructure/git/sources/git-refs.mjs';
import { versionOf } from './link-version.mjs';
import { providersFor, contractOfSelection } from './project-links.mjs';

const portOf = session => Number(session.port) || Number(/:(\d+)\//.exec(session.remoteUrl ?? '')?.[1]) || null;

/**
 * "Projetos ligados": one row per requires item of the selected version that some registered project offers, with the
 * projects whose local contract provides that name (running or not). Same rule Plan and Start enforce (resolveLinks), so the selector
 * never offers a link they would refuse.
 */
export async function linkableProjects(root, selection) {
  const registered = await findRepository(root, selection?.repositoryId, { optional: true });
  if (!registered) return [];
  const repository = forSourceMode(registered, selection.sourceMode ?? 'local');
  const consumer = await contractOfSelection(repository, selection);
  const providers = await providersFor(root, repository.id, consumer);
  // The folder's branch and unsaved changes: what "como está agora" means for each project.
  for (const provider of providers) {
    const refs = await listGitRefs(forSourceMode(provider.repository, 'local').checkoutPath).catch(() => null);
    provider.current = { branch: refs?.current?.name ?? null, changes: refs?.changes ?? 0 };
  }
  return requirements(consumer).map(item => ({ name: item.name, variable: item.variable,
    providers: providers.filter(provider => provider.input.name === item.name).map(({ repository: provider, provides, web, live, current }) =>
      ({ repositoryId: provider.id, name: provider.manifest.displayName, label: provides.label ?? provider.manifest.displayName, startable: Boolean(web), current,
        running: live.map(session => ({ id: session.id, version: versionOf(session), ...(session.commit?.branch ? { branch: session.commit.branch } : {}),
          ...(portOf(session) ? { port: portOf(session) } : {}), ...(session.createdAt ? { since: session.createdAt } : {}), users: session.users })) })) }))
    .filter(row => row.providers.length);
}
