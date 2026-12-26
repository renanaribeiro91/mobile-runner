import { useEffect, useState } from 'react';
import { LIVE_STATES } from '../../../../../src/shared/domain/sessions/states/session-states.constants.mjs';
import { invoke, onRunner } from '../../../shared/runner/model/runner';

/** Applying is refused while a session runs, so the banner asks before the click instead of after. */
export function useSessionRunning(enabled: boolean) {
  const [running, setRunning] = useState<boolean | null>(null);
  useEffect(() => {
    if (!enabled) return;
    let active = true;
    const refresh = () => {
      invoke('session.list', {}).then(result => {
        if (active && Array.isArray(result)) setRunning(result.some(item => LIVE_STATES.has((item as { state?: string })?.state ?? '')));
      }, () => {});
    };
    refresh();
    const unsubscribe = onRunner('session.*', refresh);
    return () => { active = false; unsubscribe(); };
  }, [enabled]);
  return enabled ? running : null;
}
