import type { Target } from '../../project/types/project-requirements.types';

// Machine-wide checks (tools, package server, disk) live once, in Ajustes; this page only points there.
export const machineChecks = new Set(['registry', 'disk', 'toolchain']);
export const targetLabels: Record<Target, string> = { config: 'Abrir configuração', values: 'Configurar variáveis' };
