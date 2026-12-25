// @ts-check
// The page's console, network and log stream live in the session's Logs, not in the inspector: an app that logs and requests a lot would
// otherwise make the inspector's frontend process hundreds of events a second it never shows.
export const LOGS_ONLY = /^(Network|Log|Audits)\.|^Runtime\.(consoleAPICalled|exceptionThrown|exceptionRevoked)$/;
export const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.mjs': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.woff2': 'font/woff2', '.wasm': 'application/wasm', '.map': 'application/json', '.avif': 'image/avif', '.webp': 'image/webp', '.gif': 'image/gif', '.ico': 'image/x-icon', '.md': 'text/markdown; charset=utf-8' };
/** Documentation hosts the frontend links to; the Runner hides those links instead of opening them outside. */
export const DOC_LINKS = ['developer.chrome.com', 'web.dev', 'chromestatus.com', 'goo.gle', 'developer.mozilla.org', 'spec.whatwg.org', 'w3.org', 'crbug.com'];
