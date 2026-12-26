import { useCallback, useEffect, useState } from 'react';
import { ask } from '../../../../shared/runner/model/runner';
import { explain } from '../../../../shared/runner/model/runner-error';
import type { StoredValues } from '../types/project-values.types';

/** Which variables of the scope have a value in the vault. Mounted once per project and environment. */
export function useStoredValues(scope: string) {
  const [stored, setStored] = useState<StoredValues>({ filled: null, unreadable: false, failure: '' });
  const check = useCallback(() => ask<{ keys: string[] }>('secrets.status', { scope }).then(
    ({ keys }) => setStored({ filled: new Set(keys), unreadable: false, failure: '' }),
    error => setStored({ filled: new Set(), unreadable: true, failure: explain(error) })), [scope]);
  useEffect(() => { void check(); }, [check]);
  return { ...stored, check };
}
