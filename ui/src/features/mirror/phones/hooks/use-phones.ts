import { useCallback, useEffect, useRef, useState } from 'react';
import { ask, invoke } from '../../../../shared/runner/model/runner';
import { explain } from '../../../../shared/runner/model/runner-error';
import { watchDevices } from '../../../../shared/devices/model/device-watch';
import { hostIsMac } from '../../../../shared/platforms/model/platform-labels';
import { FOLLOW_MS, SETTLE_MS } from '../constants/phone-tile.constants';
import { createSteadyList } from '../model/steady-list';
import type { Found } from '../types/use-phones.types';

/** The phones on cable or Wi-Fi, read again when one comes or goes and from time to time while the screen is in front. */
export function usePhones(active: boolean, setNotice: (text: string) => void) {
  const [found, setFound] = useState<Found | null>(null);
  const [looking, setLooking] = useState(false);
  const [list] = useState(() => createSteadyList());
  const again = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const failed = useRef(false);
  const read = useCallback(async (look = false, settle = look ? 0 : SETTLE_MS): Promise<Found | null> => {
    // What is here now shows at once; the search goes on behind it.
    if (look) { setLooking(true); await read(false, 0); }
    const reading = list.begin();
    try {
      const now = await ask<Found>('mirror.phones', look ? { look } : {});
      const next = list.take(reading, now, settle);
      if (next) setFound(before => JSON.stringify(before) === JSON.stringify(next.found) ? before : next.found);
      // The notice may be about something else: only the one of a reading that failed is taken back.
      if (failed.current || look) { failed.current = false; setNotice(''); }
      if (next?.leaving) again.current ??= setTimeout(() => { again.current = undefined; void read(); }, SETTLE_MS);
      return next?.found ?? now;
    }
    catch (error) { if (!failed.current || look) setNotice(explain(error)); failed.current = true; return null; }
    finally { if (look) setLooking(false); }
  }, [list, setNotice]);
  useEffect(() => {
    if (!active) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let open = true;
    const follow = async () => { if (!document.hidden) await read(); if (open) timer = setTimeout(() => { void follow(); }, FOLLOW_MS); };
    void follow();
    // Each platform has its own callback: the core watches only what some screen asks for.
    const changed = () => { void read(); };
    const stops = [watchDevices(changed, 'android'), ...(hostIsMac ? [watchDevices(() => changed(), 'ios')] : [])];
    return () => { open = false; clearTimeout(timer); for (const stop of stops) stop(); clearTimeout(again.current); again.current = undefined; list.forget(); };
  }, [active, list, read]);
  const forget = useCallback(async (deviceId: string) => {
    try { await invoke('mirror.forget', { deviceId }); await read(); } catch (error) { setNotice(explain(error)); }
  }, [read, setNotice]);
  return { found, looking, read, forget };
}
