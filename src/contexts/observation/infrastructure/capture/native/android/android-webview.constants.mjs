export const SOCKET = /@?webview_devtools_remote_(\d+)/g;
export const POLL_MS = 2000;
// Nothing tells when an app opens its DevTools socket, so it is looked for again, each time a little later (up to this many times `pollMs`) while there is none; a new or changed app process goes back to `pollMs`, so its first seconds are not lost.
export const BACKOFF_FACTOR = 2;
export const ATTACH_MS = 15000;
// The app is open but its WebView offers no DevTools socket this many polls in a row: it is not debuggable.
export const SILENT_POLLS = 5;
