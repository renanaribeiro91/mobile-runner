import type { Installer } from '../../../requirements/tools/types/install-tool.types';
import type { CreatedDevice, Platform } from '../types/virtual-devices.types';
import { CreateDevice } from './CreateDevice';
import { DeleteDevice } from './DeleteDevice';

/** "Criar aparelho" and, on a device the Runner created, "Apagar aparelho". */
export function DeviceTools({ platform, installer, onCreated, deletable, onDeleted }: {
  platform: Platform; installer?: Installer; onCreated: (device: CreatedDevice, options: { select: boolean }) => void;
  deletable?: { id: string; name: string; state: string }; onDeleted: () => void;
}) {
  return <span className="device-tools-row">
    <CreateDevice platform={platform} {...(installer ? { installer } : {})} onCreated={onCreated} />
    {deletable && <DeleteDevice platform={platform} device={deletable} onDeleted={onDeleted} />}</span>;
}
