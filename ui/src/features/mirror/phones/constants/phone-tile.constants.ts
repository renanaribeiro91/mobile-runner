import type { ScreenStatus } from '../../../live-screen/stream/types/use-live-screen.types';

export const LABELS: Record<ScreenStatus, string> = { connecting: 'Abrindo', live: 'Ao vivo', lost: 'Reconectando', ended: 'Parou', unsupported: 'Sem vídeo' };
