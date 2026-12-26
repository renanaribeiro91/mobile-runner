import { useEffect, useMemo, useState } from 'react';
import { useInstalls } from '../../../installs/hooks/use-installs';
import { askInstall } from '../../../installs/model/installs';
import { isActive, metBy } from '../../../../../../src/contexts/installs/domain/install-operation.mjs';
import type { InstallAsk } from '../../../installs/types/installs.types';
import { NOTHING } from '../constants/use-in-progress.constants.ts';

/** The install already going on, or last ended, for exactly this request. The core resolves it once per choice (it reads the file and the devices); the rest comes from the list the screen already follows. */
export function useMatchingInstall(request: object | null, active: boolean) {
  const { operations } = useInstalls();
  const key = request ? JSON.stringify(request) : '';
  const [resolved, setResolved] = useState<{ key: string; ask: InstallAsk }>();
  useEffect(() => {
    if (!key || !active) return;
    let live = true;
    askInstall(JSON.parse(key)).then(ask => { if (live) setResolved({ key, ask }); }, () => {});
    return () => { live = false; };
  }, [key, active]);
  // Another choice drops the answer at once: it belongs to the choice that was asked.
  const { running, last } = useMemo(() => key && resolved?.key === key ? metBy(resolved.ask, operations) : NOTHING, [resolved, key, operations]);
  const shown = running ?? last;
  return { running, last, shown, waitingBehind: shown?.state === 'QUEUED' && operations.some(item => item.id !== shown.id && item.key === shown.key && isActive(item)) };
}
