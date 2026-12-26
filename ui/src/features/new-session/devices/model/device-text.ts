import type { Objective } from '../../choice/types/session-choice.types';
import type { Platform } from '../types/virtual-devices.types';

export const nothingListed = (objective: Objective, platform: 'android' | 'ios') => objective === 'branch' ? 'Nenhum aparelho conectado. O Runner só vai gerar o app.'
  : `Nenhum aparelho disponível. ${platform === 'ios' ? 'Abra um Simulador ou conecte um iPhone' : 'Ligue um emulador ou conecte um aparelho'}${objective === 'dev' ? ' para usar o Live Reload' : ''}.`;

export const sayNeed = (platform: Platform) => platform === 'android' ? 'Nenhum sistema Android está instalado. Instale o emulador para criar aparelhos.' : 'Nenhum sistema do iPhone está instalado. Instale o simulador para criar aparelhos.';
