import { invoke } from '../../../../shared/runner/model/runner';
import { useRef, useState } from 'react';
import { Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../../../../shared/choice/components/ConfirmDialog';
import { iconSize } from '../../../../shared/icons/constants/icons.constants';
import { explain } from '../../../../shared/runner/model/runner-error';
import type { Platform } from '../types/virtual-devices.types';

/** "Apagar aparelho": only for the devices the Runner created, and only while they are off; the core checks both again. */
export function DeleteDevice({ platform, device, onDeleted }: { platform: Platform; device: { id: string; name: string; state: string }; onDeleted: () => void }) {
  const [asking, setAsking] = useState(false);
  const [failure, setFailure] = useState('');
  const busy = useRef(false);
  const running = device.state === 'ATTACHED';
  async function remove() {
    if (busy.current) return;
    busy.current = true; setAsking(false); setFailure('');
    try { await invoke('devices.delete', { platform, device: device.id }); onDeleted(); }
    catch (error) { setFailure(explain(error)); }
    finally { busy.current = false; }
  }
  return <>
    <button type="button" className="link" disabled={running} title={running ? 'Desligue o aparelho para apagar.' : undefined} onClick={() => setAsking(true)}><Trash2 size={iconSize.md} aria-hidden="true" />Apagar aparelho</button>
    {failure && <span role="alert">{failure}</span>}
    {asking && <ConfirmDialog open={asking} title={`Apagar ${device.name}?`} confirmLabel="Apagar aparelho" onCancel={() => setAsking(false)} onConfirm={() => { void remove(); }}>
      <p>O aparelho e os dados dele são removidos. Só os aparelhos que o Runner criou podem ser apagados.</p>
    </ConfirmDialog>}
  </>;
}
