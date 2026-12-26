import type { Platform, CreatedDevice } from './virtual-devices.types';
import type { Installer } from '../../../requirements/tools/types/install-tool.types';

export type Options = { open: boolean; close: () => void; platform: Platform; installer?: Installer; onCreated: (device: CreatedDevice, options: { select: boolean }) => void };
