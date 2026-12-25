import { useCallback, useEffect, useState } from 'react';
import { invoke } from '../../../shared/runner/runner';
import { explain } from '../../../shared/runner/runner-error';
import { watchDevices } from '../../../shared/model/device-watch';
import { hostIsMac } from '../../../shared/model/platform-labels';
import type { Phone } from '../model/phone.types';

type Found = { limit: number; phones: Phone[] };

/** The phones on cable or Wi-Fi, read again when one comes or goes while the screen is in front. */
export function usePhones(active: boolean, setNotice: (text: string) => void) {
  const [found, setFound] = useState<Found | null>(null);
  const [looking, setLooking] = useState(false);
  const read = useCallback(async () => {
    setLooking(true);
    try { const next = await invoke('mirror.phones', {}) as Found; setFound(next); setNotice(''); return next; }
    catch (error) { setNotice(explain(error)); return null; }
    finally { setLooking(false); }
  }, [setNotice]);
  useEffect(() => {
    if (!active) return;
    void read();
    // Each platform has its own callback: the core watches only what some screen asks for.
    const changed = () => { void read(); };
    const stops = [watchDevices(changed, 'android'), ...(hostIsMac ? [watchDevices(() => changed(), 'ios')] : [])];
    return () => { for (const stop of stops) stop(); };
  }, [active, read]);
  return { found, looking, read };
}
