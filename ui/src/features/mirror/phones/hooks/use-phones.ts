import { useCallback, useEffect, useRef, useState } from 'react';
import { ask, invoke } from '../../../../shared/runner/model/runner';
import { explain } from '../../../../shared/runner/model/runner-error';
import { watchDevices } from '../../../../shared/devices/model/device-watch';
import { hostIsMac } from '../../../../shared/platforms/model/platform-labels';
import { SETTLE_MS } from '../constants/phone-tile.constants';
import { stillLeaving } from '../model/still-leaving';
import type { Found } from '../types/use-phones.types';

/** The phones on cable or Wi-Fi, read again when one comes or goes while the screen is in front. */
export function usePhones(active: boolean, setNotice: (text: string) => void) {
  const [found, setFound] = useState<Found | null>(null);
  const [looking, setLooking] = useState(false);
  const last = useRef<Found | null>(null);
  const settle = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const read = useCallback(async (look = false, settled = look) => {
    setLooking(true);
    try {
      const { found: next, leaving } = stillLeaving(settled ? null : last.current, await ask<Found>('mirror.phones', look ? { look } : {}));
      last.current = next; setFound(next); setNotice('');
      if (leaving) settle.current ??= setTimeout(() => { settle.current = undefined; void read(false, true); }, SETTLE_MS);
      return next;
    }
    catch (error) { setNotice(explain(error)); return null; }
    finally { setLooking(false); }
  }, [setNotice]);
  useEffect(() => {
    if (!active) return;
    void read();
    // Each platform has its own callback: the core watches only what some screen asks for.
    const changed = () => { void read(); };
    const stops = [watchDevices(changed, 'android'), ...(hostIsMac ? [watchDevices(() => changed(), 'ios')] : [])];
    return () => { for (const stop of stops) stop(); clearTimeout(settle.current); settle.current = undefined; last.current = null; };
  }, [active, read]);
  const forget = useCallback(async (deviceId: string) => {
    try { await invoke('mirror.forget', { deviceId }); await read(); } catch (error) { setNotice(explain(error)); }
  }, [read, setNotice]);
  return { found, looking, read, forget };
}
