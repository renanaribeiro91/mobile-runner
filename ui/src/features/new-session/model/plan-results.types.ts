import type { Preflight } from './session-choice.types';
import type { Installer } from '../../requirements/model/install-tool.types';

export type Props = { preflight: Preflight; installer?: Installer; onFixed: () => void; onStartProject: (id: string) => void; onSettings?: () => void };
