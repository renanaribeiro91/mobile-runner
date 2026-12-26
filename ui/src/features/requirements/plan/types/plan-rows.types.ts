import type { ConfigureTarget } from '../../project/types/project-requirements.types';

export type RowActions = { onConfigure: (target: ConfigureTarget) => void; onOpenSettings: () => void; onHowTo?: () => void; onVerifyAgain: () => void };
