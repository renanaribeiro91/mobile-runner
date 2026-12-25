// @ts-check
export const DUMP_TIMEOUT_MS = 20000;
export const DUMP_TARGETS = ['/dev/tty', '/dev/stdout'];
export const RETRY_AFTER_IDLE_MS = 5000;
export const FACTS_MS = 300;
export const REASONS = {
  IDLE: 'a tela nunca fica parada (animação ou vídeo) e o Android não entrega a árvore assim',
  NO_ROOT: 'o Android não entregou a árvore agora (tela em transição)',
  EMPTY: 'o aparelho devolveu uma resposta vazia no lugar da árvore',
  UNREACHABLE: 'o aparelho não respondeu ao pedido da árvore',
};
/** A failed reading is worth waking the screen only when the device did not answer or answered nothing. */
export const WAKES = new Set([REASONS.UNREACHABLE, REASONS.EMPTY]);
export const SYSTEM_DIALOG = /mCurrentFocus=Window\{\S+ \S+ (?:android|com\.(?:google\.)?android\.(?:permissioncontroller|packageinstaller|systemui)|com\.google\.android\.gms)\//;
