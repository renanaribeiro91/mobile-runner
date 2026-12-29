import { Code, Download, GitBranch } from 'lucide-react';
import { kindLabels } from '../../../../../../src/contexts/projects/domain/version/version-label.mjs';
import type { Objective } from '../../choice/types/session-choice.types';

// One line each: what sets it apart. The full comparison is in the Live Reload e Branch guide.
export const objectives: { value: Objective; label: string; note: string; icon: typeof Code }[] = [
  { value: 'dev', label: kindLabels.dev, note: 'Sua pasta, com recarga ao salvar.', icon: Code },
  { value: 'branch', label: kindLabels.branch, note: 'Uma versão fixa, sem recarga.', icon: GitBranch },
  { value: 'install', label: 'Instalar o app', note: 'Abre sem o Runner, sem logs nem tela.', icon: Download },
];
