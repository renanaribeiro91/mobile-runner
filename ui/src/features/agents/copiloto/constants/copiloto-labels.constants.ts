import type { CopilotoState } from '../types/copiloto.types';

export const labels: Record<CopilotoState['state'], { text: string; tone?: 'ok' | 'warn' }> = {
  'not-installed': { text: 'Não instalado' },
  installed: { text: 'Instalado', tone: 'ok' },
  updating: { text: 'Atualizando' },
  unknown: { text: 'Não conferido', tone: 'warn' },
};
