import { hostIsMac } from '../../../../shared/platforms/model/platform-labels';

export const REFRESH_MS = 5000;
export const UNREAD = 'Não deu para conferir os acessos agora. O Runner tenta de novo sozinho.';
export const NO_PHONE = hostIsMac ? 'Ligue um iPhone ou um Android por cabo, ou abra o Simulador ou o Emulador.' : 'Ligue um Android por cabo ou abra o Emulador.';
export const CONTROL_ABOUT = 'Decide se o agente pode agir no app, no navegador, no Android e no iPhone. Vale para as sessões abertas e as próximas, menos onde você escolheu na própria sessão.';
export const PLATFORMS = hostIsMac ? ['web', 'android', 'ios'] as const : ['web', 'android'] as const;
