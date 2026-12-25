import { useCallback, useEffect, useState } from 'react';
import { commitChange, folderChange, readRefs, resolveCommit } from '../model/git-refs';
import type { GitRefs, ResolvedCommit } from '../model/git-refs.types';
import type { Options } from '../model/use-version-refs.types';

/** The project's branches and tags, and the commit of the one chosen. `refsTick` moves at every reread, for whoever reads beside them. */
export function useVersionRefs({ active, repositoryId, sourceMode, ref }: Options) {
  const [gitRefs, setGitRefs] = useState<{ repositoryId: string; refs: GitRefs | null } | null>(null);
  const [commit, setCommit] = useState<ResolvedCommit | null>(null);
  const [refsTick, setRefsTick] = useState(0);
  const rereadRefs = useCallback(() => setRefsTick(tick => tick + 1), []);
  // The branches and tags are read again when the screen comes back, the window regains focus or the project changes: the folder may have changed branch meanwhile.
  useEffect(() => {
    window.addEventListener('focus', rereadRefs);
    return () => window.removeEventListener('focus', rereadRefs);
  }, [rereadRefs]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: refsTick e active são os gatilhos da releitura.
  useEffect(() => {
    if (!repositoryId || !active) { if (!repositoryId) setGitRefs(null); return; }
    let live = true;
    void readRefs(repositoryId).then(found => { if (live) setGitRefs({ repositoryId, refs: found }); });
    return () => { live = false; };
  }, [repositoryId, active, refsTick]);

  // biome-ignore lint/correctness/useExhaustiveDependencies: refsTick e active são os gatilhos da releitura.
  useEffect(() => {
    if (!active || sourceMode !== 'ref' || !repositoryId || !ref) return;
    let live = true;
    void resolveCommit(repositoryId, ref).then(found => { if (live) setCommit(found); });
    return () => { live = false; };
  }, [repositoryId, sourceMode, ref, active, refsTick]);
  const refs = gitRefs?.repositoryId === repositoryId ? gitRefs.refs : null;
  return { refs, refsTick, rereadRefs, change: sourceMode === 'local' ? folderChange(refs) : commit?.ref === ref ? commitChange(commit) : '' };
}
