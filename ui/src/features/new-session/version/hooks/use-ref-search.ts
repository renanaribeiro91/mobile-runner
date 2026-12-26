import { useEffect, useState } from 'react';
import { since } from '../model/commit-age';
import type { CommitInfo, RefInfo } from '../types/git-refs.types';
import { shaPattern } from '../constants/use-ref-search.constants.ts';
import { refPattern } from '../../choice/constants/session-choice.constants.ts';
import type { RefOption, Search } from '../types/use-ref-search.types';

const optionOf = (item: RefInfo): RefOption => ({ value: item.name, label: item.name, detail: `${item.subject} · ${since(item.committedAt)}` });

/** What the typed text finds: branches, tags, a branch not listed yet or the commit of a pasted SHA. */
export function useRefSearch({ query, branches, tags, findCommit, local }: Search) {
  const [commit, setCommit] = useState<CommitInfo | null | undefined>(undefined);
  const text = query.trim().toLowerCase();
  const matches = (item: RefInfo) => item.name.toLowerCase().includes(text);
  const groups: { title: string; options: RefOption[] }[] = [
    ...(local?.label.toLowerCase().includes(text) ? [{ title: 'Na pasta', options: [{ value: '', label: local.label }] }] : []),
    { title: 'Branches', options: branches.filter(matches).map(optionOf) },
    { title: 'Tags', options: tags.filter(matches).map(optionOf) },
  ];
  const lookingForCommit = shaPattern.test(text) && groups.every(group => group.options.length === 0);
  // A branch pushed after the last fetch is not listed yet; the plan fetches it and reports it if it does not exist.
  const typed = query.trim();
  if (!lookingForCommit && typed && refPattern.test(typed) && groups.every(group => group.options.length === 0)) groups.push({ title: 'Outra branch', options: [{ value: typed, label: `Usar a branch ${typed}` }] });
  if (commit) groups.push({ title: 'Commit', options: [{ value: commit.sha, label: commit.sha.slice(0, 7), detail: `${commit.subject} · ${commit.author}` }] });
  const flat = groups.flatMap(group => group.options);

// biome-ignore lint/correctness/useExhaustiveDependencies: findCommit muda a cada render; a busca só segue o texto digitado.
  useEffect(() => {
    setCommit(undefined);
    if (!lookingForCommit) return;
    let live = true;
    const timer = setTimeout(() => { findCommit(text).then(found => { if (live) setCommit(found); }, () => { if (live) setCommit(null); }); }, 250);
    return () => { live = false; clearTimeout(timer); };
  }, [lookingForCommit, text]);
  return { groups, flat, text, commit, lookingForCommit };
}
