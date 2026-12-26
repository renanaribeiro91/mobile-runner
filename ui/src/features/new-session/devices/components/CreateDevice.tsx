import { useState } from 'react';
import { Plus } from 'lucide-react';
import { ConfirmDialog } from '../../../../shared/choice/components/ConfirmDialog';
import { iconSize } from '../../../../shared/icons/constants/icons.constants';
import { InstallTool } from '../../../requirements/tools/components/InstallTool';
import type { Installer } from '../../../requirements/tools/types/install-tool.types';
import { Skeleton } from '../../../../shared/feedback/components/Skeleton';
import { useCreateDevice } from '../hooks/use-create-device';
import type { CreatedDevice, Platform } from '../types/virtual-devices.types';
import { sayNeed } from '../model/device-text';

/** "Criar aparelho": the model and the system the tools offer, the Runner creates the virtual device and the list shows it like any other. */
export function CreateDevice({ platform, installer, onCreated }: { platform: Platform; installer?: Installer; onCreated: (device: CreatedDevice, options: { select: boolean }) => void }) {
  const [open, setOpen] = useState(false);
  const { choices, failure, creating, needTarget, picked, systems, chosenSystem, families, setModel, setSystem, read, create } = useCreateDevice({ open, close: () => setOpen(false), platform, installer, onCreated });

  return <>
    <button type="button" className="link" onClick={() => setOpen(true)}><Plus size={iconSize.md} aria-hidden="true" />Criar aparelho</button>
    {open && <ConfirmDialog open={open} title="Criar aparelho" confirmLabel={creating ? 'Criando…' : 'Criar aparelho'} confirmTone="primary" confirmDisabled={creating || !picked || !chosenSystem}
      onCancel={() => setOpen(false)} onConfirm={() => { void create(); }}>
      {choices === null && !failure && <Skeleton label="Lendo os modelos…" rows={2} />}
      {choices?.need && <p className="hint">{sayNeed(platform)}{' '}
        {needTarget && installer && <InstallTool target={needTarget} installer={installer} />}{' '}
        <button type="button" className="link" onClick={() => { void read(); }}>Verificar de novo</button></p>}
      {picked && <>
        <p className="hint">O aparelho fica na lista e liga sozinho quando uma sessão precisar dele.</p>
        <div className="field"><label htmlFor="create-device-model">Modelo</label>
          <select id="create-device-model" value={picked.id} disabled={creating} onChange={event => setModel(event.target.value)}>
            {families.map(family => <optgroup key={family} label={family}>
              {choices?.models.filter(item => item.family === family).map(item => <option key={item.id} value={item.id}>{item.name}{item.size ? ` (${item.size})` : ''}</option>)}</optgroup>)}
          </select></div>
        <div className="field"><label htmlFor="create-device-system">Sistema</label>
          <select id="create-device-system" value={chosenSystem?.id ?? ''} disabled={creating} onChange={event => setSystem(event.target.value)}>
            {systems.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></div></>}
      {failure && <p role="alert">{failure}{choices === null && <>{' '}<button type="button" className="link" onClick={() => { void read(); }}>Tentar de novo</button></>}</p>}
    </ConfirmDialog>}
  </>;
}
