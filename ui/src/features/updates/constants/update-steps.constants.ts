import type { UpdateStep } from '../types/update.types';

export const stepLabel: Record<UpdateStep, string> = {
  download: 'Baixando a nova versão…',
  dependencies: 'Preparando os arquivos necessários…',
  build: 'Preparando o aplicativo…',
  ready: 'Finalizando…',
};
