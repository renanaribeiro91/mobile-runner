import type { ConfigureTarget } from '../model/project-requirements.types';

export type RowActions = { onConfigure: (target: ConfigureTarget) => void; onOpenSettings: () => void; onHowTo?: () => void; onVerifyAgain: () => void };
