import { useCallback, useEffect, useRef, useState } from 'react';
import { ask, invoke } from '../../../../../shared/runner/model/runner';
import { useRunner } from '../../../../../shared/runner/hooks/use-runner';
import { errorOf, explain, messageFor } from '../../../../../shared/runner/model/runner-error';
import { FOCUS_READ_MS } from '../constants/use-device-window.constants.ts';
import type { DeviceWindow, Options } from '../types/use-device-window.types';
import { STARTED_OVER, STARTED_OVER_KEEPING } from '../../../../../../../src/contexts/installs/domain/install-notes.constants.mjs';

/**
 * The device's own window, outside the Runner, and starting the app over.
 * An emulator started by the Runner has no window: the core says so (DEVICE_RESTART_REQUIRED) and showing it restarts it with one, after the person agrees; the image reconnects when it is back.
 * Taking it back inside the Runner is the same restart the other way (DEVICE_CLOSE_RESTART_REQUIRED); the Simulator closes at once, because the device stays on.
 */
export function useDeviceWindow({ sessionId, canOpenOutside, live, setNotice, onRestarted, onBack }: Options) {
  const [asking, setAsking] = useState<'open' | 'close' | 'start-over' | null>(null);
  const [working, setWorking] = useState(false);
  const busy = useRef(false);
  const [outside, setOutside] = useState<DeviceWindow | null>(null);
  const readWindow = useCallback(() => {
    if (!canOpenOutside) return;
    invoke('device.capabilities', { sessionId, window: true }).then(result => { const found = (result as { window?: DeviceWindow }).window; if (found) setOutside(found); }, () => {});
  }, [sessionId, canOpenOutside]);
  // The person opens or closes the window outside the Runner too: look again when they come back to this one and when the picture starts.
  useEffect(() => {
    if (!live) return;
    readWindow();
    // Switching windows back and forth reads the device window at most once in a while: each read runs adb on the machine.
    let last = Date.now();
    const back = () => { if (Date.now() - last < FOCUS_READ_MS) return; last = Date.now(); readWindow(); };
    window.addEventListener('focus', back);
    return () => window.removeEventListener('focus', back);
  }, [live, readWindow]);
  // The device answers again after being lost: the core already restarted the picture, so the window only says it came back.
  useRunner('device.reconnected', payload => {
    if (payload?.sessionId !== sessionId) return;
    onBack(); setNotice('O aparelho voltou.'); readWindow();
  });
  async function moveWindow(kind: 'open' | 'close', restart: boolean) {
    if (busy.current) return;
    busy.current = true; setAsking(null); setWorking(true);
    if (restart) setNotice(kind === 'open' ? 'Reiniciando o emulador com janela…' : 'Reiniciando o emulador sem janela…');
    try {
      const done = await ask<{ alreadyOpen?: boolean; alreadyClosed?: boolean; restarted?: boolean }>(kind === 'open' ? 'device.openOutside' : 'device.closeOutside', { sessionId, ...(restart ? { restart: true } : {}) });
      if (done.restarted) { setNotice(''); onRestarted(); }
      else if (done.alreadyOpen) setNotice('O emulador já tem uma janela própria.');
      else if (done.alreadyClosed) setNotice('O emulador já está dentro do Runner.');
    } catch (error) {
      const { code, reason } = errorOf(error);
      if (code === (kind === 'open' ? 'DEVICE_RESTART_REQUIRED' : 'DEVICE_CLOSE_RESTART_REQUIRED') && !restart) setAsking(kind);
      else setNotice(reason ?? messageFor(code));
    } finally { busy.current = false; setWorking(false); readWindow(); }
  }
  async function startOver() {
    if (busy.current) return;
    busy.current = true; setAsking(null); setWorking(true);
    setNotice('Começando do zero…');
    try {
      const done = await ask<{ kept?: string }>('device.startOver', { sessionId });
      setNotice(done.kept ? STARTED_OVER_KEEPING : STARTED_OVER);
    }
    catch (error) { setNotice(explain(error)); }
    finally { busy.current = false; setWorking(false); }
  }

  return { asking, setAsking, working, outside, moveWindow, startOver };
}
export type DeviceWindowState = ReturnType<typeof useDeviceWindow>;
