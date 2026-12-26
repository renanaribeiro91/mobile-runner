import { useCallback, useEffect, useState } from 'react';
import { invoke } from '../../../../../shared/runner/model/runner';
import { explain } from '../../../../../shared/runner/model/runner-error';
import { recallViewport, rememberViewport } from '../../saved/model/viewport-memory';
import { FREE } from '../../saved/constants/viewport-memory.constants.ts';
import type { ViewportChoice } from '../../saved/types/viewport-memory.types';
import type { Size } from '../types/use-viewport.types';
import { sizeOf, deviceOf, windowRequest } from '../model/viewport-size';

/** The size chosen for this project's page, put on the open window without reloading it. */
export function useViewport(sessionId: string, project: string) {
  const [choice, setChoice] = useState<ViewportChoice>(() => recallViewport(project));
  const [shown, setShown] = useState<Size | null | undefined>(undefined);
  const [error, setError] = useState('');
  // The window says what it shows: closed (or resized by the agent) while this screen was away, the bar does not claim otherwise.
  const read = useCallback(() => invoke('session.page', { sessionId }).then(page => setShown((page as { size?: Size | null }).size ?? null), () => {}), [sessionId]);
  useEffect(() => {
    void read();
    window.addEventListener('focus', read);
    return () => window.removeEventListener('focus', read);
  }, [read]);

  async function apply(next: ViewportChoice) {
    setChoice(next);
    rememberViewport(project, next);
    try {
      await invoke('device.viewport', { sessionId, ...windowRequest(next) });
      setShown(next.device === FREE ? null : sizeOf(next, deviceOf(next))); setError('');
    } catch (failure) { setShown(null); setError(explain(failure)); }
  }
  const device = deviceOf(choice), size = sizeOf(choice, device);
  return { choice, device, size, error, apply, applied: shown === undefined || (shown?.width === size.width && shown.height === size.height) };
}
