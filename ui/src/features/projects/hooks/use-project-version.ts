import { invoke, onRunner } from '../../../shared/runner/runner';
import { useCallback, useEffect, useRef, useState } from 'react';
import { explain } from '../../../shared/runner/runner-error';
import type { RefInfo } from '../../new-session/model/git-refs.types';
import type { ContractView } from '../model/contract-model';

type GitRefs = { current: (RefInfo & { dirty: boolean }) | null; branches: RefInfo[]; tags: RefInfo[] };
export type Selection = { sourceMode: 'local' | 'ref'; ref?: string };

const call = <T,>(channel: string, payload: object) => invoke(channel, payload) as Promise<T>;

/** The version the project page follows: the branch the folder is on until the person picks another one. */
export function useProjectVersion(repositoryId: string) {
  const [refs, setRefs] = useState<GitRefs | null>(null);
  const [picked, setPicked] = useState('');
  useEffect(() => {
    let live = true;
    setRefs(null); setPicked('');
    if (!repositoryId) return;
    call<GitRefs>('git.branches', { repositoryId }).then(found => { if (live) setRefs(found); }, () => { if (live) setRefs({ current: null, branches: [], tags: [] }); });
    return () => { live = false; };
  }, [repositoryId]);
  const folder = refs?.current?.name ?? '';
  const ref = picked || folder;
  // No project open, or its branches not read yet: nothing to read, so nothing can fail or show stale.
  const selection: Selection | null = !repositoryId || refs === null ? null : !ref || ref === folder || !folder ? { sourceMode: 'local' } : { sourceMode: 'ref', ref };
  return { refs, ref, folder, selection, setRef: setPicked };
}

/** What `contract.read` says about the chosen version: read once, shared by the Configuração and Variáveis tabs. */
export function useProjectContract(repositoryId: string, selection: Selection | null) {
  const [view, setView] = useState<ContractView | null>(null);
  const [failure, setFailure] = useState('');
  const latest = useRef(0);
  // A version already read answers at once while the page is open; saving the file reads it again.
  const seen = useRef(new Map<string, ContractView>());
  useEffect(() => { if (!repositoryId) seen.current.clear(); }, [repositoryId]);
  const key = repositoryId && selection ? `${repositoryId}\0${selection.sourceMode}\0${selection.ref ?? ''}` : '';
// biome-ignore lint/correctness/useExhaustiveDependencies: key já resume projeto e versão escolhida.
  const load = useCallback(async (force = false) => {
    if (!key || !selection) return;
    const request = ++latest.current;
    const known = force ? undefined : seen.current.get(key);
    if (known) { setView(known); setFailure(''); return; }
    const previous = seen.current.get(key);
    try {
      const found = await call<ContractView>('contract.read', { repositoryId, ...selection });
      if (request !== latest.current) return;
      // A read that finds the same commit and file keeps the view as it is, so whoever is editing loses nothing.
      if (previous && previous.version.sha === found.version.sha && previous.text === found.text && previous.folderBranch === found.folderBranch) { setFailure(''); return; }
      seen.current.set(key, found); setView(found); setFailure('');
    }
    catch (error) { if (request === latest.current) { setView(null); setFailure(explain(error)); } }
  }, [key]);
// biome-ignore lint/correctness/useExhaustiveDependencies: load já muda junto com key.
  useEffect(() => { setView(seen.current.get(key) ?? null); setFailure(''); void load(); }, [load]);
  // The file may be created or edited outside the Runner, and the folder may change branch or receive a pull: the Runner says so and it is read again.
  useEffect(() => {
    const again = () => { void load(true); };
    window.addEventListener('focus', again);
    const unsubscribe = onRunner('project.changed', payload => {
      if ((payload as { repositoryId?: string } | undefined)?.repositoryId === repositoryId) again();
    });
    return () => { window.removeEventListener('focus', again); unsubscribe(); };
  }, [load, repositoryId]);
  return { view, failure, reload: () => load(true), loading: Boolean(selection) && view === null && !failure };
}
