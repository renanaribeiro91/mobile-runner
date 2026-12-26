import type { Row, Control } from '../../../../../../../src/contexts/devices/domain/control/environment/environment-panel.constants.mjs';
import type { Platform } from './environment-memory.types';
import type { Environment } from '../hooks/use-environment';

export type Props = { row: Row; platform: Platform; environment: Environment; applied?: string; onPick: (control: Control, row: Row) => void };
