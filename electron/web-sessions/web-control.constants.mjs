// @ts-check
/** What the DevTools frontend may ask of the page it inspects: its own domains, never the browser, the target list or request interception. */
export const INSPECTOR_DOMAINS = new Set(['DOM', 'CSS', 'Overlay', 'Network', 'Page', 'Runtime', 'Log', 'DOMStorage', 'IndexedDB', 'CacheStorage', 'Storage', 'Performance', 'Profiler', 'HeapProfiler', 'Debugger', 'DOMDebugger', 'Inspector', 'Emulation', 'Audits', 'Accessibility', 'Animation', 'LayerTree', 'Memory', 'ServiceWorker', 'Media', 'Input']);
export const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const MAX_PARAMS_BYTES = 1024 * 1024;
/** What may look at the window without opening one: reading the history and reading a value from the page. */
export const PEEK_METHODS = new Set(['Page.getNavigationHistory', 'Runtime.evaluate', 'Runner.pageSize']);
/** How long a command waits for a window that is still loading or getting its debugger back. */
export const CONTROL_WAIT_MS = 8000;
export const CONTROL_POLL_MS = 150;
export const WEB_URL = /^https?:\/\//i;
