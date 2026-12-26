import type { StartState } from '../types/start-button.types';
import { Play, Download, ExternalLink } from 'lucide-react';

export const LOOKS: Record<StartState, { label: string; icon?: typeof Play }> = {
  starting: { label: 'Iniciando…' }, checking: { label: 'Verificando…' }, installing: { label: 'Instalando…' },
  install: { label: 'Instalar no aparelho', icon: Download }, 'install-again': { label: 'Instalar de novo', icon: Download },
  open: { label: 'Abrir a sessão em andamento', icon: ExternalLink }, start: { label: 'Iniciar sessão', icon: Play },
};
