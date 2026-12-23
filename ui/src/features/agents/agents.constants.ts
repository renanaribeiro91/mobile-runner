import { hostIsMac } from '../platform-labels';

export const REFRESH_MS = 5000;
export const UNREAD = 'Não deu para conferir os acessos agora. O Runner tenta de novo sozinho.';
export const NO_PHONE = hostIsMac ? 'Ligue um iPhone ou um Android por cabo, ou abra o Simulador ou o Emulador.' : 'Ligue um Android por cabo ou abra o Emulador.';
export const CONTROL_ABOUT = 'É o que deixa o agente ler a tela do aparelho (botões, textos, campos), tocar, digitar, rolar e tirar print. Liga sozinho na primeira vez que o agente precisar da tela; logs, rede e inspetor funcionam sem ele. A chave ao lado vale para as sessões abertas e as próximas, menos onde você escolheu na própria sessão.';
export const PLATFORMS = hostIsMac ? ['web', 'android', 'ios'] as const : ['web', 'android'] as const;
