import { useEffect, useState } from 'react';
import { explain } from '../../../../../shared/runner/model/runner-error';
import type { Databases, Kind, StorageCall, Table } from '../../table/types/storage.types';
import { DATABASE_KINDS } from '../constants/use-storage-tree.constants.ts';

export const keyOf = (kind: Kind, database: string) => `${kind}\n${database}`;

/** The app's databases and, for each one opened, its tables. */
export function useStorageTree(call: StorageCall, reads: number, onFail: (failure: unknown) => void) {
  const [databases, setDatabases] = useState<Partial<Record<Kind, Databases>>>({});
  const [open, setOpen] = useState<Record<string, Table[]>>({});
  useEffect(() => {
    let live = true;
    const put = (kind: Kind, found: Databases) => { if (live) setDatabases(current => ({ ...current, [kind]: found })); };
    for (const kind of DATABASE_KINDS) call({ kind, action: 'databases' }).then(
      result => put(kind, { names: result.databases.map((item: { name: string }) => item.name) }),
      failure => put(kind, { names: [], problem: explain(failure) }));
    return () => { live = false; };
  }, [call, reads]);
  const toggle = (kind: Kind, database: string) => {
    const key = keyOf(kind, database);
    if (open[key]) { setOpen(({ [key]: _closed, ...rest }) => rest); return; }
    call({ kind, action: 'schema', database }).then(result => setOpen(current => ({ ...current, [key]: result.tables })), onFail);
  };
  return { databases, open, toggle, closeAll: () => setOpen({}) };
}
