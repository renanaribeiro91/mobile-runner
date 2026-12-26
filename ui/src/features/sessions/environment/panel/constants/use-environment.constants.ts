/** The device is asked what it accepts for at most this long: the panel never waits in silence. */
export const READ_DEADLINE_MS = 8000;
export const DEADLINE = Symbol('deadline');
export const SLOW_DEVICE = 'O aparelho demorou a responder. Tente de novo; se continuar, confira se ele está ligado e desbloqueado.';
