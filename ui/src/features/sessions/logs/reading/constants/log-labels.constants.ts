import type { Facet, Step } from '../types/log-model.types';

export const shortChannelLabels: Record<string, string> = { runner: 'Runner', build: 'Build', console: 'App', http: 'Rede', analytics: 'Analytics', android: 'Nativo', ios: 'Nativo', activity: 'Agente' };
export const levelLabels: Record<string, string> = { trace: 'Detalhe', debug: 'Depuração', info: 'Info', warn: 'Aviso', error: 'Erro', fatal: 'Grave' };
export const stepLabels: Record<Step['state'], string> = { running: 'em andamento', done: 'concluída', failed: 'falhou' };
export const facetShown = ({ key, value }: Facet) => key === 'level' ? levelLabels[value] ?? value : key === 'origin' ? shortChannelLabels[value] ?? value : value;
