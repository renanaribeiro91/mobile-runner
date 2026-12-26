import { useState } from 'react';
import { explain } from '../../../../../shared/runner/model/runner-error';
import type { Editing, Kind, StorageCall } from '../../table/types/storage.types';

/** Writes one key at a time in the page's storage and has the table read again. */
export function useStorageEdit(call: StorageCall, kind: Kind, onWritten: () => void) {
  const [editing, setEditing] = useState<Editing | null>(null);
  const [writeProblem, setWriteProblem] = useState('');
  const start = (next: Editing | null) => { setWriteProblem(''); setEditing(next); };
  const attempt = async (work: () => Promise<unknown>) => {
    try { await work(); } catch (failure) { setWriteProblem(explain(failure)); }
  };
  const written = () => { start(null); onWritten(); };
  return {
    editing, writeProblem, change: setEditing, start,
    edit: (key: string) => attempt(async () => { const result = await call({ kind, action: 'get', key }); start({ key, value: String(result.value ?? ''), original: key }); }),
    remove: (key: string) => attempt(async () => { await call({ kind, action: 'remove', key }); written(); }),
    save: () => attempt(async () => {
      if (!editing?.key) return;
      const { key, value, original } = editing;
      await call({ kind, action: 'set', key, value });
      // A renamed key moves: the old one is taken off only once the new one is saved.
      if (original && original !== key) await call({ kind, action: 'remove', key: original });
      written();
    }),
  };
}
