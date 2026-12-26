import type { Preflight } from '../../choice/types/session-choice.types';
import type { Installer } from '../../../requirements/tools/types/install-tool.types';

export type Props = { preflight: Preflight; installer?: Installer; onFixed: () => void; onStartProject: (id: string) => void; onSettings?: () => void };
