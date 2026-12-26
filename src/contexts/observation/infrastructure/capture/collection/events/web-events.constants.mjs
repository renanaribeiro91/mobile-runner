export const METHODS = new Set(['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'HEAD', 'OPTIONS']);
export const CONSOLE_LEVELS = { log: 'info', info: 'info', debug: 'debug', trace: 'debug', warning: 'warn', warn: 'warn', error: 'error', assert: 'error', verbose: 'debug' };
/** Where the line came from and the structured values, as the page reported them. */
export const SERVICE_WORKER = /(?:^|[/.-])(?:ngsw(?:-worker)?|service-?worker|sw|workbox[\w.-]*)\.js$|^\s*\[?(?:service ?worker|ngsw|sw)\b/i;
/**
 * One event seen in the Runner's browser window as a session log line. The window sends raw facts; this decides what
 * is shown: console text as it came, and for requests method, path with query, status and duration.
 * Headers, cookies and bodies live in the request record.
 */
export const NATIVE_LEVELS = { trace: 'trace', debug: 'debug', info: 'info', warn: 'warn', error: 'error', fatal: 'fatal' };
