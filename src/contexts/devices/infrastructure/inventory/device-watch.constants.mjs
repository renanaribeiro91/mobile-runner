// @ts-check
export const USBMUXD = '/var/run/usbmuxd';
/** The slow read of Simulators and Xcode devices waits at most this many times its base interval when nothing changes. */
export const SLOW_BACKOFF_CAP = 2;
export const RETRY_MIN_MS = 1000;
export const RETRY_MAX_MS = 30000;
export const ADB_HOST = '127.0.0.1';
export const TRACK_REQUEST = 'host:track-devices';
export const TRACK_HELLO = TRACK_REQUEST.length.toString(16).padStart(4, '0') + TRACK_REQUEST;
