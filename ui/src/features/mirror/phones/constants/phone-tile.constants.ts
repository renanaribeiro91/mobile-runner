import type { ScreenStatus } from '../../../live-screen/stream/types/use-live-screen.types';

export const LABELS: Record<ScreenStatus, string> = { connecting: 'Abrindo', live: 'Ao vivo', lost: 'Reconectando', ended: 'Parou', unsupported: 'Sem vídeo' };
/** An iPhone with no cable is started by the person, on the iPhone. */
export const WAITING = 'Esperando o iPhone';
/** Where the picture of an iPhone with no cable starts. */
export const FROM_IPHONE = 'abre pelo Espelhar Tela do iPhone';
