import { ask, invoke } from '../../../../../shared/runner/model/runner';
import { useEffect, useState } from 'react';
import { SessionNotice } from '../../../workspace/notices/components/SessionNotice';
import { ACTIONS, SOON_MS, CALM_MS } from '../constants/control-status.constants.ts';
import type { Capabilities } from '../types/control-status.types';
import { controlNotices } from '../model/control-notices';

/** Shown while control is preparing (never once the screen is live: its first frame is the proof that control is ready), limited or refused; polls the session's controller only if the agent already started it, so looking never starts the device agent. Its action starts the control again in the core. */
export function ControlStatus({ sessionId, device, active, appConnected = false, live = false }: { sessionId: string; device: string; active: boolean; appConnected?: boolean; live?: boolean }) {
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [retrying, setRetrying] = useState(false);
  useEffect(() => {
    if (!active) return;
    let live = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => invoke('device.capabilities', { sessionId }).then(
      value => {
        if (!live) return;
        const found = value as Capabilities;
        setCaps(found);
        timer = setTimeout(read, found.state === 'ready' && found.mode !== 'mirroring' && !found.openOnNetwork ? CALM_MS : SOON_MS);
      },
      () => { if (live) timer = setTimeout(read, CALM_MS); });
    void read();
    return () => { live = false; clearTimeout(timer); };
  }, [sessionId, active]);
  async function again() {
    setRetrying(true);
    try { setCaps(await ask<Capabilities>('device.capabilities', { sessionId, retry: true })); } catch { /* the next read says what is wrong */ } finally { setRetrying(false); }
  }
  const notices = caps ? controlNotices(live && caps.state === 'preparing' ? { ...caps, state: 'ready' } : caps, device, appConnected) : [];
  return <>{notices.map(item => <SessionNotice key={item.title} tone={item.tone} title={item.title} testId="control-status"
    action={item.action && <button type="button" disabled={retrying} onClick={() => { void again(); }}>{ACTIONS[item.action]}</button>}>{item.text}</SessionNotice>)}</>;
}
