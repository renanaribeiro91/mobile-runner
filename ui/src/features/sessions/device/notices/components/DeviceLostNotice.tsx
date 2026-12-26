import { ask } from '../../../../../shared/runner/model/runner';
import { useState } from 'react';
import * as Tooltip from '@radix-ui/react-tooltip';
import { Power } from 'lucide-react';
import { iconSize } from '../../../../../shared/icons/constants/icons.constants';
import { explain, messageFor } from '../../../../../shared/runner/model/runner-error';
import { SessionNotice } from '../../../workspace/notices/components/SessionNotice';
import { DeviceTooltip } from '../../buttons/components/DeviceTooltip';
import { REVIVE_TIP } from '../constants/device-lost-notice.constants.ts';

/** The one message while the session's device is gone: a virtual device (emulator or Simulator) offers to be turned on again; a physical one says to reconnect it. */
export function DeviceLostNotice({ sessionId, virtual }: { sessionId: string; virtual: boolean }) {
  const [reviving, setReviving] = useState(false);
  const [note, setNote] = useState('');
  async function revive() {
    if (reviving) return;
    setReviving(true); setNote('');
    try {
      const done = await ask<{ running?: boolean }>('device.restartDevice', { sessionId });
      if (done.running) setNote('O aparelho já está ligado; ele volta em instantes.');
    } catch (error) { setNote(explain(error)); }
    finally { setReviving(false); }
  }
  return <SessionNotice tone="warn" title="Aparelho desconectado" testId="device-lost"
    action={virtual && <Tooltip.Provider><DeviceTooltip label={REVIVE_TIP}><button type="button" disabled={reviving} aria-busy={reviving} onClick={() => { void revive(); }}><Power size={iconSize.md} aria-hidden="true" />{reviving ? 'Ligando o aparelho…' : 'Ligar o aparelho de novo'}</button></DeviceTooltip></Tooltip.Provider>}>
    {note || (virtual ? 'O aparelho foi desligado. A sessão continua ativa: ligue o aparelho de novo e o app abre sozinho.' : messageFor('DEVICE_DISCONNECTED'))}
  </SessionNotice>;
}
