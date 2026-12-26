import { useCallback, useEffect, useRef, useState } from 'react';
import { invoke, onRunner } from '../../../../shared/runner/model/runner';
import { explain } from '../../../../shared/runner/model/runner-error';
import type { AccessGroup, GrantFailure } from '../types/access.types';
import { REFRESH_MS } from '../../overview/constants/agents.constants';

/** What this computer and each phone still have to allow, kept current while the tab is in front. */
export function useDeviceAccess() {
  const [access, setAccess] = useState<AccessGroup[] | null>(null);
  const [accessUnread, setAccessUnread] = useState(false);
  const [granting, setGranting] = useState('');
  const [grantFailure, setGrantFailure] = useState<GrantFailure | null>(null);
  const reading = useRef(false);
  const show = useCallback((answer: unknown) => { setAccess((answer as { groups: AccessGroup[] }).groups); setAccessUnread(false); }, []);
  // Visibility and focus often arrive together: one read serves both.
  const loadAccess = useCallback(() => {
    if (reading.current) return;
    reading.current = true;
    invoke('agents.access', {}).then(show).catch(() => { setAccess(previous => previous ?? []); setAccessUnread(true); }).finally(() => { reading.current = false; });
  }, [show]);
  // The Runner watches the phones only while this screen is visible; it pushes each change here instead of being asked.
  useEffect(() => {
    let watching = false;
    const sync = () => {
      const visible = document.visibilityState === 'visible';
      if (visible === watching) return;
      watching = visible;
      void invoke('agents.watch', { on: visible }).catch(() => {});
      if (visible) loadAccess();
    };
    const unsubscribe = onRunner('agents.access', show);
    sync();
    document.addEventListener('visibilitychange', sync);
    window.addEventListener('focus', loadAccess);
    return () => {
      document.removeEventListener('visibilitychange', sync);
      window.removeEventListener('focus', loadAccess);
      unsubscribe();
      if (watching) void invoke('agents.watch', { on: false }).catch(() => {});
    };
  }, [loadAccess, show]);
  // A read that failed says so and is tried again by itself; it is never shown as "all ready" or "no phone".
  useEffect(() => {
    if (!accessUnread) return;
    const timer = setInterval(() => { if (document.visibilityState === 'visible') loadAccess(); }, REFRESH_MS);
    return () => clearInterval(timer);
  }, [accessUnread, loadAccess]);
  async function grant(id: string) {
    setGranting(id); setGrantFailure(null);
    try { await invoke('agents.grant', { id }); } catch (error) { setGrantFailure({ id, message: explain(error) }); }
    finally { setGranting(''); loadAccess(); }
  }
  return { access, accessUnread, granting, grantFailure, grant };
}
