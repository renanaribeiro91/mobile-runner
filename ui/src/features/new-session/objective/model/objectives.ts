import { Code, Download, GitBranch } from 'lucide-react';
import { kindLabels } from '../../../../../../src/contexts/projects/domain/version/version-label.mjs';
import type { Objective } from '../../choice/types/session-choice.types';

// Each choice says, where it is made: what runs, whether it needs the Runner open, whether the session is followed, and which projects can be linked.
export const objectives: { value: Objective; label: string; note: string; facts: string; icon: typeof Code }[] = [
  { value: 'dev', label: kindLabels.dev, note: 'Roda a sua pasta, com recarga ao salvar.', facts: 'Precisa do Runner aberto. Acompanha logs, rede e tela. Projetos ligados: local ou de uma branch.', icon: Code },
  { value: 'branch', label: kindLabels.branch, note: 'Roda uma branch fixa, sem recarga.', facts: 'Precisa do Runner aberto. Acompanha logs, rede e tela. Projetos ligados: local ou de uma branch.', icon: GitBranch },
  { value: 'install', label: 'Instalar o app', note: 'Instala o app completo no aparelho.', facts: 'Funciona sozinho, com o Runner fechado. Não acompanha logs, rede nem tela. Projetos ligados: endereço publicado.', icon: Download },
];
