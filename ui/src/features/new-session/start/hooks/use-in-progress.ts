import { useEffect, useMemo, useRef, useState } from 'react';
import { invoke, useRunner } from '../../../../shared/runner/model/runner';
import { askInstall, isActive, metBy, useInstalls } from '../../../installs/model/installs';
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

/** The session in progress that already is exactly this choice, as the core says: the button opens it instead of starting a second one. Asked again when the choice or any session changes. */
export function useMatchingSession(request: object | null, active: boolean, starting: boolean) {
  const key = request ? JSON.stringify(request) : '';
  const [matched, setMatched] = useState<{ key: string; id: string }>();
  const [tick, setTick] = useState(0);
  const states = useRef(new Map<string, string>());
  useRunner('session.changed', payload => {
    const { id, state } = payload ?? {};
    if (!id || !state || states.current.get(id) === state) return;
    states.current.set(id, state);
    setTick(value => value + 1);
  });
  // biome-ignore lint/correctness/useExhaustiveDependencies: a session starting, stopping or changing state changes the answer.
  useEffect(() => {
    if (!key || !active) return;
    let live = true;
    invoke('session.match', JSON.parse(key)).then(
      found => { const id = (found as { running?: { id?: unknown } } | null)?.running?.id; if (live) setMatched({ key, id: typeof id === 'string' ? id : '' }); },
      () => { if (live) setMatched(undefined); });
    return () => { live = false; };
  }, [key, active, starting, tick]);
  return key && matched?.key === key ? matched.id : '';
}
