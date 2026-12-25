import { invoke } from '../../../../shared/runner/runner';
import { useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Power } from 'lucide-react';
import { iconSize } from '../../../../shared/components/icons';
import { explain, messageFor } from '../../../../shared/runner/runner-error';
import { SessionNotice } from '../../workspace/components/SessionNotice';
import { DeviceTooltip } from './DeviceTooltip';

export const REVIVE_TIP = 'Liga o aparelho de novo, sem janela própria: a imagem volta aqui. Leva alguns segundos; o app abre outra vez e a sessão, os logs e o Live Reload continuam.';

/** The one message while the session's device is gone: a virtual device (emulator or Simulator) offers to be turned on again; a physical one says to reconnect it. */
export function DeviceLostNotice({ sessionId, virtual }: { sessionId: string; virtual: boolean }) {
  const [reviving, setReviving] = useState(false);
  const [note, setNote] = useState('');
  async function revive() {
    if (reviving) return;
    setReviving(true); setNote('');
    try {
      const done = await invoke('device.restartDevice', { sessionId }) as { running?: boolean };
      if (done.running) setNote('O aparelho já está ligado; ele volta em instantes.');
    } catch (error) { setNote(explain(error)); }
    finally { setReviving(false); }
  }
  return <SessionNotice tone="warn" title="Aparelho desconectado" testId="device-lost"
    action={virtual && <Tooltip.Provider><DeviceTooltip label={REVIVE_TIP}><button type="button" disabled={reviving} aria-busy={reviving} onClick={() => { void revive(); }}><Power size={iconSize.md} aria-hidden="true" />{reviving ? 'Ligando o aparelho…' : 'Ligar o aparelho de novo'}</button></DeviceTooltip></Tooltip.Provider>}>
    {note || (virtual ? 'O aparelho foi desligado. A sessão continua ativa: ligue o aparelho de novo e o app abre sozinho.' : messageFor('DEVICE_DISCONNECTED'))}
  </SessionNotice>;
}
