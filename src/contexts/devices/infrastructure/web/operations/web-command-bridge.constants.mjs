// @ts-check
/**
 * Request and answer between the core (utility process) and Electron main, which owns the session's browser window.
 * Only the core calls it; main answers `web.command` with `web.result`, after checking the method against its own closed list.
 * @param {{ postMessage: (message: object) => void }} port @param {{ timeoutMs?: number }} [options]
 */
/** The codes main answers with that mean something to the caller; anything else is a failed command. */
export const PASSED_CODES = new Set(['WEB_COMMAND_DENIED', 'WEB_CONTROL_UNAVAILABLE', 'RECORDING_EMPTY', 'RECORDING_ALREADY_RUNNING', 'RECORDING_NOT_RUNNING', 'CAPTURE_UNSUPPORTED', 'DISK_SPACE_CRITICAL']);
