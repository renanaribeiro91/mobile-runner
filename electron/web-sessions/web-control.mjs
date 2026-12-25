// @ts-check
import { pageSizeOf, showPageAt } from '../windows/page-size.mjs';

// The core drives a Web session's browser window through Electron main, which alone holds its debugger. Main forwards
// only the protocol methods below; anything else is refused here, whatever the core asks.
export const webMethods = new Set([
  'Runner.pageSize', 'Runner.showPageAt', 'Runner.window', 'Runner.recordStart', 'Runner.recordStop',
  'Runtime.evaluate', 'Runtime.callFunctionOn',
  'Input.dispatchMouseEvent', 'Input.dispatchKeyEvent', 'Input.insertText',
  'Emulation.setGeolocationOverride', 'Emulation.clearGeolocationOverride', 'Emulation.setEmulatedMedia', 'Emulation.setLocaleOverride',
  'Network.emulateNetworkConditions', 'Browser.grantPermissions', 'Browser.setPermission', 'Browser.resetPermissions',
  'Page.captureScreenshot', 'Page.navigate', 'Page.reload', 'Page.getNavigationHistory', 'Page.navigateToHistoryEntry',
]);
/** What the DevTools frontend may ask of the page it inspects: its own domains, never the browser, the target list or request interception. */
const INSPECTOR_DOMAINS = new Set(['DOM', 'CSS', 'Overlay', 'Network', 'Page', 'Runtime', 'Log', 'DOMStorage', 'IndexedDB', 'CacheStorage', 'Storage', 'Performance', 'Profiler', 'HeapProfiler', 'Debugger', 'DOMDebugger', 'Inspector', 'Emulation', 'Audits', 'Accessibility', 'Animation', 'LayerTree', 'Memory', 'ServiceWorker', 'Media', 'Input']);
export const inspectorMethod = method => INSPECTOR_DOMAINS.has(String(method).split('.')[0]) && !['Page.navigate', 'Page.setDocumentContent'].includes(method);
const SESSION_ID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
const MAX_PARAMS_BYTES = 1024 * 1024;
/** What may look at the window without opening one: reading the history and reading a value from the page. */
const PEEK_METHODS = new Set(['Page.getNavigationHistory', 'Runtime.evaluate', 'Runner.pageSize']);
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
  if (method === 'Runner.pageSize') { reply({ ok: true, value: window ? pageSizeOf(window) : null }); return true; }
  // A window just opened (or whose debugger is being attached again) is given a moment before the page counts as unavailable.
  const opened = async (/** @type {(target: any) => boolean} */ ready) => {
    let target = window;
    for (let waited = 0; !ready(target) && waited < controlWaitMs; waited += CONTROL_POLL_MS) { await new Promise(resolve => setTimeout(resolve, CONTROL_POLL_MS)); target = open(sessionId); }
    return target;
  };
  // Not CDP: "Janela inteira", which fills the work area of the monitor the window is on (no system full screen) and gives the earlier size back on leaving it.
  const ownCommand = method === 'Runner.window';
  const canRun = (/** @type {any} */ target) => Boolean(target?.maximize);
  const runOwn = (/** @type {any} */ target) => {
    if (!['maximize', 'restore'].includes(params?.mode)) reply({ ok: false, error: { code: 'WEB_COMMAND_DENIED' } });
    else { fitWindow(target, params.mode); reply({ ok: true, value: {} }); }
  };
  if (ownCommand && canRun(window)) { runOwn(window); return true; }
  // Not CDP either: the video of the session's own window, recorded in main where the window lives. Starting waits for the window like any other command.
  const recording = method === 'Runner.recordStart';
  const canRecord = (/** @type {any} */ target) => Boolean(target?.webContents);
  if (recording || method === 'Runner.recordStop') {
    const fail = (/** @type {any} */ error) => reply({ ok: false, error: { code: typeof error?.code === 'string' ? error.code : 'WEB_COMMAND_FAILED' } });
    if (!recorder) { fail({ code: 'CAPTURE_UNSUPPORTED' }); return true; }
    if (method === 'Runner.recordStop') { recorder.stop(sessionId).then((/** @type {any} */ value) => reply({ ok: true, value }), fail); return true; }
    void (async () => {
      const target = canRecord(window) ? window : await opened(canRecord);
      if (!canRecord(target)) { fail({ code: 'WEB_CONTROL_UNAVAILABLE' }); return; }
      await recorder.start(sessionId, target, String(params?.file ?? '')).then((/** @type {any} */ value) => reply({ ok: true, value }), fail);
    })();
    return true;
  }
  void (async () => {
    const ready = (/** @type {any} */ item) => ownCommand ? canRun(item) : Boolean(item?.webContents?.debugger?.isAttached());
    const target = peeking || ready(window) ? window : await opened(ready);
    if (ownCommand) { if (canRun(target)) runOwn(target); else reply({ ok: false, error: { code: 'WEB_CONTROL_UNAVAILABLE' } }); return; }
    const debuggerOf = target?.webContents?.debugger;
    if (!debuggerOf?.isAttached()) { reply({ ok: false, error: { code: 'WEB_CONTROL_UNAVAILABLE' } }); return; }
    try { reply({ ok: true, value: await (method === 'Runner.showPageAt' ? showPageAt(target, params) : debuggerOf.sendCommand(method, params)) }); }
    catch (error) { reply({ ok: false, error: { code: 'WEB_COMMAND_FAILED', message: String(/** @type {any} */ (error)?.message ?? '').slice(0, 300) } }); }
  })();
  return true;
}
