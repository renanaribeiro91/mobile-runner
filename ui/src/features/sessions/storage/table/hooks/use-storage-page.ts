import { useEffect, useState } from 'react';
import { problemOf } from '../../../workspace/tabs/model/tab-problem';
import { readPage } from '../model/storage-page';
import type { StorageCall, StoragePlace, StorageReading } from '../types/storage.types';

/** The page of what is selected in the tree, read again at every new place or when `reads` grows; the last one stays while the next is on its way. */
export function useStoragePage(call: StorageCall, place: StoragePlace, reads: number) {
  const [reading, setReading] = useState<StorageReading>({ page: null, loading: false, problem: null });
  // biome-ignore lint/correctness/useExhaustiveDependencies: `reads` pede a mesma leitura de novo.
  useEffect(() => {
    let live = true;
    setReading(current => ({ ...current, loading: true, problem: null }));
    readPage(call, place.selection, place.offset).then(
      found => { if (live) setReading({ ...found, loading: false, problem: null }); },
      failure => { if (live) setReading(current => ({ ...current, page: null, loading: false, problem: problemOf(failure) })); });
    return () => { live = false; };
  }, [call, place, reads]);
  return { ...reading, fail: (failure: unknown) => setReading(current => ({ ...current, problem: problemOf(failure) })) };
}
