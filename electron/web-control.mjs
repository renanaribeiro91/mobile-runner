// @ts-check
// The core drives a Web session's browser window through Electron main, which alone holds its debugger. Main forwards
// only the protocol methods below; anything else is refused here, whatever the core asks.
export const webMethods = new Set([
  'Runner.contentSize', 'Runner.window', 'Runner.recordStart', 'Runner.recordStop',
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
/** How long a command waits for a window that is still loading or getting its debugger back. */
const CONTROL_WAIT_MS = 8000;
const CONTROL_POLL_MS = 150;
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
 * @param {any} message @param {{ open: (sessionId: string) => { webContents: any, getContentSize?: () => number[], maximize?: () => void } | null, core: { postMessage: (message: object) => void }, inspect?: (sessionId: string, on: boolean) => void, peek?: (sessionId: string) => { webContents: any, getContentSize?: () => number[], maximize?: () => void } | null, recorder?: { start: (sessionId: string, window: any, file: string) => Promise<any>, stop: (sessionId: string) => Promise<any> }, controlWaitMs?: number }} context
 */
export function handleWebCommand(message, { open, core, inspect = () => {}, peek = () => null, recorder, controlWaitMs = CONTROL_WAIT_MS }) {
  if (message?.channel === 'web.inspect') { if (SESSION_ID.test(message.payload?.sessionId)) inspect(message.payload.sessionId, message.payload.on === true); return true; }
  if (message?.channel !== 'web.command' || typeof message.id !== 'string') return false;
  const reply = (/** @type {object} */ body) => core.postMessage({ channel: 'web.result', id: message.id, ...body });
  const { sessionId, method, params, inspector, peek: onlyIfOpen } = message.payload ?? {};
  const shaped = params === undefined || (params !== null && typeof params === 'object' && !Array.isArray(params) && JSON.stringify(params).length <= MAX_PARAMS_BYTES);
  if (!SESSION_ID.test(sessionId) || typeof method !== 'string' || !(inspector === true ? inspectorMethod(method) : webMethods.has(method)) || !shaped || (method === 'Page.navigate' && !WEB_URL.test(String(params?.url)))) { reply({ ok: false, error: { code: 'WEB_COMMAND_DENIED' } }); return true; }
  // Reading where the page is must not open a window nobody asked for: only the history read may look without opening.
  const peeking = onlyIfOpen === true && PEEK_METHODS.has(method);
  const window = peeking ? peek(sessionId) : open(sessionId);
  // Not CDP: the size of the browser window itself, which an emulated viewport no longer reports; and "Janela inteira", which fills the work area of the monitor the window is on (no system full screen) and gives the earlier size back on leaving it.
  const ownCommand = method === 'Runner.contentSize' || method === 'Runner.window';
  const canRun = (/** @type {any} */ target) => method === 'Runner.contentSize' ? Boolean(target?.getContentSize) : Boolean(target?.maximize);
  const runOwn = (/** @type {any} */ target) => {
    if (method === 'Runner.contentSize') { const [width, height] = target.getContentSize(); reply({ ok: true, value: { width, height } }); }
    else if (!['maximize', 'restore'].includes(params?.mode)) reply({ ok: false, error: { code: 'WEB_COMMAND_DENIED' } });
    else { fitWindow(target, params.mode); reply({ ok: true, value: {} }); }
  };
  if (ownCommand && canRun(window)) { runOwn(window); return true; }
  // Not CDP either: the video of the session's own window, recorded in main where the window lives.
  if (method === 'Runner.recordStart' || method === 'Runner.recordStop') {
    const fail = (/** @type {any} */ error) => reply({ ok: false, error: { code: typeof error?.code === 'string' ? error.code : 'WEB_COMMAND_FAILED' } });
    if (!recorder) { fail({ code: 'CAPTURE_UNSUPPORTED' }); return true; }
    if (method === 'Runner.recordStop') { recorder.stop(sessionId).then((/** @type {any} */ value) => reply({ ok: true, value }), fail); return true; }
    if (!window?.webContents) { fail({ code: 'WEB_CONTROL_UNAVAILABLE' }); return true; }
    recorder.start(sessionId, window, String(params?.file ?? '')).then((/** @type {any} */ value) => reply({ ok: true, value }), fail);
    return true;
  }
  void (async () => {
    // A window just opened (or whose debugger is being attached again) is given a moment before the page counts as unavailable.
    let target = window;
    const ready = (/** @type {any} */ item) => ownCommand ? canRun(item) : item?.webContents?.debugger?.isAttached();
    for (let waited = 0; !peeking && !ready(target) && waited < controlWaitMs; waited += CONTROL_POLL_MS) { await new Promise(resolve => setTimeout(resolve, CONTROL_POLL_MS)); target = open(sessionId); }
    if (ownCommand) { if (canRun(target)) runOwn(target); else reply({ ok: false, error: { code: 'WEB_CONTROL_UNAVAILABLE' } }); return; }
    const debuggerOf = target?.webContents?.debugger;
    if (!debuggerOf?.isAttached()) { reply({ ok: false, error: { code: 'WEB_CONTROL_UNAVAILABLE' } }); return; }
    try { reply({ ok: true, value: await debuggerOf.sendCommand(method, params) }); }
    catch (error) { reply({ ok: false, error: { code: 'WEB_COMMAND_FAILED', message: String(/** @type {any} */ (error)?.message ?? '').slice(0, 300) } }); }
  })();
  return true;
}
