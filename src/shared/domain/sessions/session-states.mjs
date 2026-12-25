// @ts-check
import { TERMINAL_STATES, UNCERTAIN_REASONS } from './session-states.constants.mjs';

/** A session whose app or server is up. @param {{ state?: string } | null | undefined} session */
export const isRunning = session => session?.state === 'RUNNING' || session?.state === 'APP_READY';

/** The Runner could not confirm that the session's processes stopped. */
export const isUncertain = (/** @type {{ state?: string, reason?: string, ownsProcesses?: boolean }} */ session) =>
  session.state === 'STOP_FAILED' || (session.state === 'FAILED' && UNCERTAIN_REASONS.has(session.reason ?? ''));

/** Ended, and the Runner knows nothing of it still runs. */
export const hasEnded = (/** @type {{ state?: string, reason?: string }} */ session) => TERMINAL_STATES.has(session.state ?? '') && !isUncertain(session);

/** Cleaning that touches shared folders waits for this session. */
export const holdsCleaning = (/** @type {{ state?: string, reason?: string, ownsProcesses?: boolean }} */ session) =>
  isUncertain(session) ? session.ownsProcesses !== false : !TERMINAL_STATES.has(session.state ?? '');

/** One main state per session: label and color tone. */
export const mainStatus = Object.freeze({
  CREATED: ['Iniciando', 'warn'], READY: ['Iniciando', 'warn'], STAGING: ['Iniciando', 'warn'], STARTING: ['Iniciando', 'warn'], CHECKING: ['Verificando', 'warn'],
  RUNNING: ['Em execução', 'ok'], APP_READY: ['Em execução', 'ok'], STOPPING: ['Parando', 'warn'], STOP_FAILED: ['Não parou', 'danger'], STOPPED: ['Parada', undefined],
  SUCCEEDED: ['Concluída', 'ok'], FAILED: ['Falhou', 'danger'], BLOCKED: ['Bloqueada', 'danger'], NOT_RUN: ['Não executada', undefined],
});
export const stateLabel = (/** @type {string} */ state) => /** @type {Record<string, (string | undefined)[]>} */ (mainStatus)[state]?.[0] ?? state;
