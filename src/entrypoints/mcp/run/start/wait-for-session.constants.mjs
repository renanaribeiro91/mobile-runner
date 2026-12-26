// @ts-check
import { TERMINAL_STATES } from '../../../../shared/domain/sessions/states/session-states.constants.mjs';

/** How long a ready session waits for its first screen to have something on it, and how much of it the answer brings. */
export const FIRST_SCREEN_MS = 20_000;
export const FIRST_SCREEN_NODES = 60;
export const FAILED_STATES = new Set([...TERMINAL_STATES, 'STOPPING', 'STOP_FAILED']);
export const READY = new Set(['REMOTE_HTTP_READY', 'APP_LAUNCHED']);
