import type { ScreenStatus } from '../../../live-screen/stream/types/use-live-screen.types';

export const LABELS: Record<ScreenStatus, string> = { connecting: 'Abrindo', live: 'Ao vivo', lost: 'Reconectando', ended: 'Parou', unsupported: 'Sem vídeo' };
/** A phone that leaves the Wi-Fi for a moment keeps its place in the list this long, so the list does not blink. */
export const SETTLE_MS = 1500;
/** A phone that leaves the Wi-Fi tells nobody: with the page in front, the list is read again this often. */
export const FOLLOW_MS = 2000;
/** An iPhone with no cable is started by the person, on the iPhone. */
export const WAITING = 'Esperando o iPhone';
/** Where the picture of an iPhone with no cable starts. */
export const FROM_IPHONE = 'abre pelo Espelhar Tela do iPhone';
