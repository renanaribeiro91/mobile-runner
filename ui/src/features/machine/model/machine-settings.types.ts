import type { ReactNode } from 'react';
import type { MachineCheck } from '../hooks/use-machine-check';
import type { machineReport } from './machine-report';
import type { Installer } from '../../requirements/model/install-tool.types';

export type Props = { title: ReactNode; machine: MachineCheck; report: ReturnType<typeof machineReport>; usedPlatforms: string[]; installer: Installer; active: boolean; onOpenSessions: () => void };
