import { useEffect, useRef, useState } from 'react';
import { invoke } from '../../../../shared/runner/model/runner';
import { useRunner } from '../../../../shared/runner/hooks/use-runner';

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
