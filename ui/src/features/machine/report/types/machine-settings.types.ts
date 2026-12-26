import type { ReactNode } from 'react';
import type { MachineCheck } from '../hooks/use-machine-check';
import type { machineReport } from '../model/machine-report';
import type { Installer } from '../../../requirements/tools/types/install-tool.types';

export type Props = { title: ReactNode; machine: MachineCheck; report: ReturnType<typeof machineReport>; usedPlatforms: string[]; installer: Installer; active: boolean; onOpenSessions: () => void };
