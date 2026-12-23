import { useCallback, useEffect, useState } from 'react';
import { invoke } from '../../runner';
import { explain } from '../../runner-error';
import { watchDevices } from '../device-watch';
import { hostIsMac } from '../platform-labels';
import type { Phone } from './phone.types';

type Control = { enabled: boolean };
type Found = { limit: number; phones: Phone[]; control: Control };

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
  const changeControl = async (enabled: boolean) => {
    try { const control = await invoke('device.agentControl', { mirror: true, enabled }) as Control; setFound(now => now && { ...now, control }); setNotice(''); }
    catch (error) { setNotice(explain(error)); }
  };
  useEffect(() => {
    if (!active) return;
    void read();
    // Each platform has its own callback: the core watches only what some screen asks for.
    const changed = () => { void read(); };
    const stops = [watchDevices(changed, 'android'), ...(hostIsMac ? [watchDevices(() => changed(), 'ios')] : [])];
    return () => { for (const stop of stops) stop(); };
  }, [active, read]);
  return { found, looking, read, changeControl };
}
