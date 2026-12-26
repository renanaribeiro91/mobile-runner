import { useCallback, useEffect, useState } from 'react';
import { invoke } from '../../../../../shared/runner/model/runner';
import { explain } from '../../../../../shared/runner/model/runner-error';
import { catalog, recallViewport, rememberViewport } from '../../saved/model/viewport-memory';
import { FREE } from '../../saved/constants/viewport-memory.constants.ts';
import type { ViewportChoice } from '../../saved/types/viewport-memory.types';
import type { Size, Device } from '../types/use-viewport.types';

/** The size the page is shown at, from the person's choice: the device (or free numbers), turned or not. */
function sizeOf(choice: ViewportChoice, device: Device | undefined) {
  const base = device ?? choice;
  const [width, height] = choice.rotated ? [base.height, base.width] : [base.width, base.height];
  return { width, height };
}

export const deviceOf = (choice: ViewportChoice, id = choice.device): Device | undefined => catalog.find(item => item.id === id) ?? choice.custom.find(item => item.id === id);

function windowRequest(next: ViewportChoice) {
  if (next.device === FREE) return { reset: true, window: 'maximize' };
  const device = deviceOf(next);
  const known = catalog.some(item => item.id === next.device) ? { preset: next.device } : { deviceScaleFactor: device?.dpr ?? 1, mobile: Boolean(device), touch: Boolean(device) };
  return { window: 'restore', params: { ...known, ...sizeOf(next, device), ...(next.zoom === 'fit' ? { fit: true } : { scale: Number(next.zoom) }) } };
}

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
