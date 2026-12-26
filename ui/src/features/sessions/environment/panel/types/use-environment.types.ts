import type { Control } from '../../../../../../../src/contexts/devices/domain/control/environment/environment-panel.constants.mjs';

export type RunControl = (control: Control, options?: { params?: Record<string, string | number>; said?: string }) => Promise<boolean>;
