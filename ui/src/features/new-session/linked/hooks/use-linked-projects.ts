import { remember } from '../../../../shared/memory/model/last-choice';
import { linkKey, linkMismatch, linkTo, providerOf } from '../model/linked-version';
import type { Link, LinkRow } from '../../choice/types/session-choice.types';
import type { SessionChoice } from '../../choice/hooks/use-session-choice';
import { useLinkableProjects } from './use-linkable-projects';
import { useLinkedRefs } from './use-linked-refs';

/**
 * Another registered project that offers an address (a remote, an API) the project requires can be linked to this one, running or not: the Runner starts it when it is not.
 * In Desenvolver every project runs from its folder as it is, the linked ones included; a version is chosen only in Testar uma branch.
 * The plan checks whether the project accepts it. Native too, in Desenvolver and Testar uma branch, where the app loads the dev server; an installed app uses the published address.
 */
export function useLinkedProjects({ active, choice, allowed, refsTick }: { active: boolean; choice: SessionChoice; allowed: boolean; refsTick: number }) {
  const { selection: { repositoryId, sourceMode, links: linked }, dispatch } = choice;
  const { rows, picked, setPicked, versions, setVersions, decidedFor } = useLinkableProjects({ active, choice, allowed, refsTick });
  const fromFolder = sourceMode === 'local';
  const versionOf = (id: string) => fromFolder ? '' : versions[id] ?? '';
  // The version is the one the mode allows now: a branch chosen in the other mode never comes along.
  const links = linked.map(link => linkTo(link.repositoryId, versionOf(link.repositoryId)));
  const providerIds = rows.map(row => providerOf(row, picked)?.repositoryId).join(',');
  const { refs, offers } = useLinkedRefs({ active, providerIds, links, refsTick });

  const decide = (value: Link[]) => { decidedFor.current = repositoryId; dispatch({ type: 'links', value }); };
  const isLinked = (id: string) => links.some(link => link.repositoryId === id);
  /** The links left when a row stops using any of its projects. */
  const without = (row: LinkRow) => links.filter(link => !row.providers.some(item => item.repositoryId === link.repositoryId));
  return {
    rows: allowed ? rows : [], refs, isLinked, versionOf, fromFolder,
    active: allowed && rows.length > 0 ? links : [],
    providerOf: (row: LinkRow) => providerOf(row, picked),
    blocked: allowed && links.some(link => {
      const row = rows.find(item => item.providers.some(provider => provider.repositoryId === link.repositoryId));
      return Boolean(row && link.sourceMode === 'ref' && linkMismatch(offers[linkKey(link.repositoryId, link.ref ?? '')], row, ''));
    }),
    mismatch: (row: LinkRow) => {
      const { repositoryId: id, label } = providerOf(row, picked);
      return isLinked(id) && versionOf(id) ? linkMismatch(offers[linkKey(id, versionOf(id))], row, label) : '';
    },
    setOnCode: (row: LinkRow, on: boolean) => { const { repositoryId: id } = providerOf(row, picked); decide(on ? [...without(row), linkTo(id, versionOf(id))] : without(row)); },
    pickProvider(row: LinkRow, id: string) {
      const linked = isLinked(providerOf(row, picked).repositoryId);
      setPicked(current => ({ ...current, [row.name]: id }));
      if (linked) decide([...without(row), linkTo(id, versionOf(id))]);
    },
    pickVersion(id: string, ref: string) {
      setVersions(current => { const merged = { ...current, [id]: ref }; remember(repositoryId, { links: merged }); return merged; });
      if (isLinked(id)) decide([...links.filter(link => link.repositoryId !== id), linkTo(id, ref)]);
    },
  };
}
export type LinkedProjects = ReturnType<typeof useLinkedProjects>;
