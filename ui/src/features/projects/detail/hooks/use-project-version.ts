import { useEffect, useState } from 'react';
import { ask } from '../../../../shared/runner/model/runner';
import type { GitRefs, Selection } from '../types/use-project-version.types';

/** The version the project page follows: the branch the folder is on until the person picks another one. Mounted once per project. */
export function useProjectVersion(repositoryId: string) {
  const [refs, setRefs] = useState<GitRefs | null>(null);
  const [picked, setPicked] = useState('');
  useEffect(() => {
    let live = true;
    ask<GitRefs>('git.branches', { repositoryId }).then(found => { if (live) setRefs(found); }, () => { if (live) setRefs({ current: null, branches: [], tags: [] }); });
    return () => { live = false; };
  }, [repositoryId]);
  const folder = refs?.current?.name ?? '';
  const ref = picked || folder;
  // Its branches not read yet: nothing to read, so nothing can fail or show stale.
  const selection: Selection | null = refs === null ? null : !ref || ref === folder || !folder ? { sourceMode: 'local' } : { sourceMode: 'ref', ref };
  return { refs, ref, folder, selection, setRef: setPicked };
}
