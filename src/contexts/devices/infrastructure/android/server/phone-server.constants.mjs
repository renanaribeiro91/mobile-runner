// @ts-check
export const REMOTE_JAR = '/data/local/tmp/mobile-runner-scrcpy.jar';
export const SERVER_CLASS = 'com.genymobile.scrcpy.Server';
export const CONNECT_ATTEMPTS = 60;
export const CONNECT_RETRY_MS = 100;
/** The server takes one connection and no other: on a slow Wi-Fi its first byte is waited for, because giving up on it loses the server. One that is not listening yet closes at once. */
export const DUMMY_BYTE_MS = 10_000;
export const OUTPUT_TAIL = 300;
