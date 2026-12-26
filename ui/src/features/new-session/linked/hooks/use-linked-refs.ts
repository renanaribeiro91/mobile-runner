import { useEffect, useState } from 'react';
import { invoke } from '../../../../shared/runner/model/runner';
import { readRefs } from '../../version/model/git-refs';
import type { GitRefs } from '../../version/types/git-refs.types';
import { linkKey } from '../model/linked-version';
import type { Link } from '../../choice/types/session-choice.types';

/** Each linked project's branches and tags, and what the chosen branch of each offers (its contract's provides name, null without a contract), keyed by linkKey. */
export function useLinkedRefs({ active, providerIds, links, refsTick }: { active: boolean; providerIds: string; links: Link[]; refsTick: number }) {
  const [refs, setRefs] = useState<Record<string, GitRefs | null>>({});
  const [offers, setOffers] = useState<Record<string, string | null>>({});

  // biome-ignore lint/correctness/useExhaustiveDependencies: providerIds resume as linhas; a releitura segue a tela e a janela.
  useEffect(() => {
    if (!providerIds || !active) return;
    let live = true;
    for (const id of providerIds.split(',')) void readRefs(id).then(found => { if (live) setRefs(current => ({ ...current, [id]: found })); });
    return () => { live = false; };
  }, [providerIds, active, refsTick]);

  const chosenRefs = JSON.stringify(links.filter(link => link.sourceMode === 'ref' && link.ref).map(link => linkKey(link.repositoryId, link.ref ?? '')));
  // biome-ignore lint/correctness/useExhaustiveDependencies: chosenRefs resume as versões escolhidas; refsTick relê quando a janela volta.
  useEffect(() => {
    let live = true;
    for (const key of JSON.parse(chosenRefs) as string[]) {
      const [id, ref] = JSON.parse(key) as [string, string];
      // A failed read stays unknown: the row never blocks on a doubt, and the plan names the real cause.
      invoke('session.options', { repositoryId: id, sourceMode: 'ref', ref }).then(result => {
        const options = result as { contract?: { provides?: { name?: string } | null }; noConfiguration?: boolean } | null;
        const offer = options?.contract ? options.contract.provides?.name ?? '' : options?.noConfiguration ? null : undefined;
        if (live && offer !== undefined) setOffers(current => ({ ...current, [key]: offer }));
      }, () => {});
    }
    return () => { live = false; };
  }, [chosenRefs, refsTick]);

  return { refs, offers };
}
