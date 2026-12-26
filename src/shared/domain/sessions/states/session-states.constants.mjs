// @ts-check
/** A session this core still answers for: its processes may be running, or a stop failed and they may still be. */
export const LIVE_STATES = Object.freeze(new Set(['READY', 'STARTING', 'RUNNING', 'APP_READY', 'STOPPING', 'STOP_FAILED']));
/** A session that changes no more. */
export const TERMINAL_STATES = Object.freeze(new Set(['STOPPED', 'FAILED', 'NOT_RUN', 'SUCCEEDED']));
/** Why a FAILED session may still own a live process. */
export const UNCERTAIN_REASONS = Object.freeze(new Set(['PROCESS_OWNERSHIP_UNVERIFIED', 'PROCESS_STOP_FAILED', 'CLEANUP_FAILED', 'CLEANUP_UNVERIFIED']));
