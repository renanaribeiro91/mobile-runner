// @ts-check
// The core drives a Web session's browser window through Electron main, which alone holds its debugger. Main forwards
// only the protocol methods below; anything else is refused here, whatever the core asks.
export const webMethods = new Set([
  'Runner.contentSize', 'Runner.window',
  'Runtime.evaluate', 'Runtime.callFunctionOn',
  'Input.dispatchMouseEvent', 'Input.dispatchKeyEvent', 'Input.insertText',
  'Emulation.setGeolocationOverride', 'Emulation.clearGeolocationOverride', 'Emulation.setEmulatedMedia', 'Emulation.setLocaleOverride', 'Emulation.setDeviceMetricsOverride', 'Emulation.clearDeviceMetricsOverride', 'Emulation.setUserAgentOverride', 'Emulation.setTouchEmulationEnabled',
  'Network.emulateNetworkConditions', 'Browser.grantPermissions', 'Browser.setPermission', 'Browser.resetPermissions',
  'Page.captureScreenshot', 'Page.navigate', 'Page.reload', 'Page.getNavigationHistory', 'Page.navigateToHistoryEntry',
]);
/** What the DevTools frontend may ask of the page it inspects: its own domains, never the browser, the target list or request interception. */
const INSPECTOR_DOMAINS = new Set(['DOM', 'CSS', 'Overlay', 'Network', 'Page', 'Runtime', 'Log', 'DOMStorage', 'IndexedDB', 'CacheStorage', 'Storage', 'Performance', 'Profiler', 'HeapProfiler', 'Debugger', 'DOMDebugger', 'Inspector', 'Emulation', 'Audits', 'Accessibility', 'Animation', 'LayerTree', 'Memory', 'ServiceWorker', 'Media', 'Input']);
export const inspectorMethod = method => INSPECTOR_DOMAINS.has(String(method).split('.')[0]) && !['Page.navigate', 'Page.setDocumentContent'].includes(method);
const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MAX_PARAMS_BYTES = 1024 * 1024;
/** What may look at the window without opening one: reading the history and reading a value from the page. */
const PEEK_METHODS = new Set(['Page.getNavigationHistory', 'Runtime.evaluate']);
const WEB_URL = /^https?:\/\//i;

/** Whether each window was already maximized before the Runner maximized it, so leaving "Janela inteira" does not shrink a window the person had maximized. */
const maximizedBefore = new WeakMap();
/** @param {any} window @param {'maximize' | 'restore'} mode */
export function fitWindow(window, mode) {
  if (mode === 'maximize') {
    if (window.isMinimized()) window.restore();
    if (!maximizedBefore.has(window)) maximizedBefore.set(window, window.isMaximized());
    if (!window.isMaximized()) window.maximize();
  } else if (maximizedBefore.has(window)) {
    if (!maximizedBefore.get(window) && window.isMaximized()) window.unmaximize();
    maximizedBefore.delete(window);
  }
}

/**
 * Answers a `web.command` message from the core; returns false for any other message.
 * `open(sessionId)` gives the session's browser window, opening it when it is closed.
 * @param {any} message @param {{ open: (sessionId: string) => { webContents: any, getContentSize?: () => number[], maximize?: () => void } | null, core: { postMessage: (message: object) => void }, inspect?: (sessionId: string, on: boolean) => void, peek?: (sessionId: string) => { webContents: any, getContentSize?: () => number[], maximize?: () => void } | null }} context
 */
export function handleWebCommand(message, { open, core, inspect = () => {}, peek = () => null }) {
  if (message?.channel === 'web.inspect') { if (SESSION_ID.test(message.payload?.sessionId)) inspect(message.payload.sessionId, message.payload.on === true); return true; }
  if (message?.channel !== 'web.command' || typeof message.id !== 'string') return false;
  const reply = (/** @type {object} */ body) => core.postMessage({ channel: 'web.result', id: message.id, ...body });
  const { sessionId, method, params, inspector, peek: onlyIfOpen } = message.payload ?? {};
  const shaped = params === undefined || (params !== null && typeof params === 'object' && !Array.isArray(params) && JSON.stringify(params).length <= MAX_PARAMS_BYTES);
  if (!SESSION_ID.test(sessionId) || typeof method !== 'string' || !(inspector === true ? inspectorMethod(method) : webMethods.has(method)) || !shaped || (method === 'Page.navigate' && !WEB_URL.test(String(params?.url)))) { reply({ ok: false, error: { code: 'WEB_COMMAND_DENIED' } }); return true; }
  // Reading where the page is must not open a window nobody asked for: only the history read may look without opening.
  const window = onlyIfOpen === true && PEEK_METHODS.has(method) ? peek(sessionId) : open(sessionId);
  // Not CDP: the size of the browser window itself, which an emulated viewport no longer reports.
  if (method === 'Runner.contentSize' && window?.getContentSize) { const [width, height] = window.getContentSize(); reply({ ok: true, value: { width, height } }); return true; }
  // Not CDP either: "Janela inteira" fills the work area of the monitor the window is on (no system full screen); leaving it gives the earlier size back.
  if (method === 'Runner.window' && window?.maximize) { if (!['maximize', 'restore'].includes(params?.mode)) reply({ ok: false, error: { code: 'WEB_COMMAND_DENIED' } }); else { fitWindow(window, params.mode); reply({ ok: true, value: {} }); } return true; }
  const debuggerOf = window?.webContents?.debugger;
  if (!debuggerOf?.isAttached()) { reply({ ok: false, error: { code: 'WEB_CONTROL_UNAVAILABLE' } }); return true; }
  void Promise.resolve().then(() => debuggerOf.sendCommand(method, params)).then(
    value => reply({ ok: true, value }),
    error => reply({ ok: false, error: { code: 'WEB_COMMAND_FAILED', message: String(error?.message ?? '').slice(0, 300) } }));
  return true;
}
