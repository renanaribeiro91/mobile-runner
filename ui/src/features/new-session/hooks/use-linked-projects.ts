import { useEffect, useRef, useState } from 'react';
import { invoke } from '../../../shared/runner/runner';
import { recall, remember } from '../../../shared/model/last-choice';
import { readRefs } from '../model/git-refs';
import type { GitRefs } from '../model/git-refs.types';
import { linkKey, linkMismatch, linkTo, providerOf, runsIn } from '../model/linked-version';
import type { Link, LinkRow } from '../model/session-choice.types';
import type { SessionChoice } from './use-session-choice';

/**
 * Another registered project that offers an address (a remote, an API) the project requires can be linked to this one, running or not: the Runner starts it when it is not.
 * The plan checks whether the project accepts it. Native too, in Desenvolver and Testar uma branch, where the app loads the dev server; an installed app uses the published address.
 */
export function useLinkedProjects({ active, choice: { selection, preflight, dispatch }, allowed, refsTick }: { active: boolean; choice: SessionChoice; allowed: boolean; refsTick: number }) {
  const { repositoryId, sourceMode, links } = selection;
  const [rows, setRows] = useState<LinkRow[]>([]);
  const [picked, setPicked] = useState<Record<string, string>>({});
  // The version chosen for each linked project ('' is its folder), and what each one's branches and tags are.
  const [versions, setVersions] = useState<Record<string, string>>({});
  const [refs, setRefs] = useState<Record<string, GitRefs | null>>({});
  // What each chosen branch of a linked project offers (its contract's provides name, null without a contract), keyed by linkKey.
  const [offers, setOffers] = useState<Record<string, string | null>>({});
  const decidedFor = useRef('');

  // biome-ignore lint/correctness/useExhaustiveDependencies: preflight.status refaz a busca; links e ref não devem rebuscar a cada mudança.
  useEffect(() => {
    if (!allowed) { setRows([]); return; }
    let live = true;
    invoke('session.linkable', { repositoryId, sourceMode, ...(sourceMode === 'local' ? {} : { ref: selection.ref.trim() }) }).then(list => {
      if (!live || !Array.isArray(list)) return;
      const found = (list as LinkRow[]).filter(row => typeof row?.name === 'string' && Array.isArray(row.providers));
      setRows(found);
      setPicked(current => Object.fromEntries(found.map(row => [row.name, row.providers.some(item => item.repositoryId === current[row.name]) ? current[row.name] : (row.providers.find(item => item.running.length) ?? row.providers[0])?.repositoryId ?? ''])));
      const remembered = recall().projects?.[repositoryId]?.links ?? {};
      setVersions(current => ({ ...remembered, ...current }));
      // "Seu código" comes on only when a single project offers the name and it already runs in the version remembered for it; with two or more the person chooses. Once the person decides for this project, that decision stays.
      const versionOf = (id: string) => remembered[id] ?? '';
      const defaults = found.filter(row => row.providers.length === 1 && runsIn(row.providers[0], versionOf(row.providers[0].repositoryId))).map(row => linkTo(row.providers[0].repositoryId, versionOf(row.providers[0].repositoryId)));
      if (defaults.length && !links.length && decidedFor.current !== repositoryId) dispatch({ type: 'links', value: defaults });
    }, () => { if (live) setRows([]); });
    return () => { live = false; };
  }, [allowed, repositoryId, sourceMode, selection.ref, preflight.status, active, refsTick]);

  const providerIds = rows.map(row => providerOf(row, picked)?.repositoryId).join(',');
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

  const decide = (value: Link[]) => { decidedFor.current = repositoryId; dispatch({ type: 'links', value }); };
  const isLinked = (id: string) => links.some(link => link.repositoryId === id);
  /** The links left when a row stops using any of its projects. */
  const without = (row: LinkRow) => links.filter(link => !row.providers.some(item => item.repositoryId === link.repositoryId));
  const versionOf = (id: string) => versions[id] ?? '';
  return {
    rows: allowed ? rows : [], refs, isLinked, versionOf,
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
