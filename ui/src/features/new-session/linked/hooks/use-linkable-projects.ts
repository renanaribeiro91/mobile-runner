import { useEffect, useMemo, useRef, useState } from 'react';
import { invoke } from '../../../../shared/runner/model/runner';
import { recall } from '../../../../shared/memory/model/last-choice';
import { linkTo, runsIn } from '../model/linked-version';
import type { LinkRow } from '../../choice/types/session-choice.types';
import type { SessionChoice } from '../../choice/hooks/use-session-choice';

/** The registered projects that offer what this one requires, which of them is picked for each name and the version chosen for each ('' is its folder). */
export function useLinkableProjects({ active, choice: { selection, preflight, dispatch }, allowed, refsTick }: { active: boolean; choice: SessionChoice; allowed: boolean; refsTick: number }) {
  const { repositoryId, sourceMode, links } = selection;
  // The rows are of the project they were read for: another project starts without them instead of showing the previous one's until its own arrive.
  const [listed, setListed] = useState<{ of: string; rows: LinkRow[] }>({ of: '', rows: [] });
  const rows = useMemo(() => listed.of === repositoryId ? listed.rows : [], [listed, repositoryId]);
  const [picked, setPicked] = useState<Record<string, string>>({});
  // The version chosen is of the project it was chosen in: another project that links the same one has its own.
  const [chosen, setChosen] = useState<Record<string, Record<string, string>>>({});
  const versions = chosen[repositoryId] ?? {};
  const setVersions = (update: (current: Record<string, string>) => Record<string, string>) => setChosen(all => ({ ...all, [repositoryId]: update(all[repositoryId] ?? {}) }));
  const decidedFor = useRef('');

  // biome-ignore lint/correctness/useExhaustiveDependencies: preflight.status refaz a busca; links e ref não devem rebuscar a cada mudança.
  useEffect(() => {
    const setRows = (found: LinkRow[]) => setListed({ of: repositoryId, rows: found });
    if (!allowed) { setRows([]); return; }
    let live = true;
    invoke('session.linkable', { repositoryId, sourceMode, ...(sourceMode === 'local' ? {} : { ref: selection.ref.trim() }) }).then(list => {
      if (!live || !Array.isArray(list)) return;
      const found = (list as LinkRow[]).filter(row => typeof row?.name === 'string' && Array.isArray(row.providers));
      setRows(found);
      setPicked(current => Object.fromEntries(found.map(row => [row.name, row.providers.some(item => item.repositoryId === current[row.name]) ? current[row.name] : (row.providers.find(item => item.running.length) ?? row.providers[0])?.repositoryId ?? ''])));
      const remembered = recall().projects?.[repositoryId]?.links ?? {};
      setVersions(current => ({ ...remembered, ...current }));
      // "Seu código" comes on only when a single project offers the name and it already runs in the version this mode uses (the folder in Desenvolver, else the remembered one); with two or more the person chooses. Once the person decides for this project, that decision stays.
      const versionOf = (id: string) => sourceMode === 'local' ? '' : remembered[id] ?? '';
      const defaults = found.filter(row => row.providers.length === 1 && runsIn(row.providers[0], versionOf(row.providers[0].repositoryId))).map(row => linkTo(row.providers[0].repositoryId, versionOf(row.providers[0].repositoryId)));
      if (defaults.length && !links.length && decidedFor.current !== repositoryId) dispatch({ type: 'links', value: defaults });
    }, () => { if (live) setRows([]); });
    return () => { live = false; };
  }, [allowed, repositoryId, sourceMode, selection.ref, preflight.status, active, refsTick]);

  return { rows, picked, setPicked, versions, setVersions, decidedFor };
}
