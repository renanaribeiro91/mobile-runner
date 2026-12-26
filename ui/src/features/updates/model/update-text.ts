import { messageFor } from '../../../shared/runner/model/runner-error';
import type { UpdateStatus } from '../types/update.types';
import { stepLabel } from '../constants/update-steps.constants';

export function textOf({ phase, current, latest, step, error }: UpdateStatus, sessionRunning: boolean | null) {
  if (phase === 'available') return `Nova versão ${latest} disponível.`;
  if (phase === 'preparing') return `Preparando a versão ${latest}… ${step ? stepLabel[step] : ''}`.trim();
  if (phase === 'ready') return `A versão ${latest} está pronta.${sessionRunning ? ' Pare as sessões em andamento para atualizar.' : ''}`;
  if (phase === 'applying') return 'Atualizando… o Runner vai reiniciar.';
  if (phase === 'applied') return `Atualizado para a versão ${current}.`;
  return error ?? messageFor('CORE_FAILURE');
}
