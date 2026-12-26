export const installLabels: Record<string, [string, string | undefined]> = {
  QUEUED: ['Aguardando', 'warn'], PREPARING: ['Preparando', 'warn'], BUILDING: ['Gerando', 'warn'], INSTALLING: ['Instalando', 'warn'], VALIDATING: ['Validando', 'warn'],
  DONE: ['Concluído', 'ok'], FAILED: ['Falhou', 'danger'], CANCELLED: ['Cancelado', undefined], UNKNOWN: ['Desconhecido', 'warn'],
};
