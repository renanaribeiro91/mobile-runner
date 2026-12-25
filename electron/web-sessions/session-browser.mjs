// The browser window the Runner opens for a Web session. It records what the app prints and requests for as long as it
// is open, so Console and Rede show what the person did, not only what loaded. The collector is shared with the Android
// and iOS transports (src/contexts/observation/infrastructure/capture/collection/cdp-collector.mjs); the core stores what it sends.
import { createCollector } from '../../src/contexts/observation/infrastructure/capture/collection/cdp-collector.mjs';
import { startResolvingProxy } from '../../src/contexts/device-route/infrastructure/dns/resolving-proxy.mjs';
import { restorePageSize } from '../windows/page-size.mjs';
import { STEP_BINDING, stepsScript } from '../../src/contexts/observation/infrastructure/capture/page/page-steps.mjs';
import { reduxHookScript } from '../../src/contexts/observation/infrastructure/inspector/state/redux-hook.mjs';

const STEPS = stepsScript(`if (window.top === window) window.${STEP_BINDING}(JSON.stringify(step));`);
/** Longest the store hook may hold the app's page back: past it the app opens without the Store tab rather than not at all. */
const HOOK_WAIT_MS = 3000;
/** A debugger that could not be attached again (the page was mid-swap) is tried again until it works or the window closes. */
const RETRY_MS = 500;
const RETRIES = 20;

/** `ready()` is true once the window finished loading the session's URL: before that it shows about:blank and takes no agent commands. */
export function openSessionBrowser({ sessionId, url, BrowserWindow, send, forward = () => {}, notify = () => {}, startProxy = startResolvingProxy }) {
  // Hidden until the person opens it: background reads (the panels, the agent) reach the page without putting a window in front of anyone.
  const window = new BrowserWindow({ width: 1280, height: 860, title: 'Mobile Runner', show: false, paintWhenInitiallyHidden: true, webPreferences: { backgroundThrottling: false,
    partition: `mr-session-${sessionId}`, contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const contents = window.webContents;
  const collector = createCollector({ command: (method, params) => contents.isDestroyed() ? Promise.reject(new Error('page closed')) : contents.debugger.sendCommand(method, params), emit: events => send({ sessionId, events }) });
  let loaded = false;
  contents.on('did-finish-load', () => { if (contents.getURL() !== 'about:blank') loaded = true; });
  // The inspector hears the page's protocol events only while it is open: nothing is forwarded otherwise.
  let inspecting = false;
  const onMessage = (_event, method, params) => { collector.onMessage(method, params); if (inspecting) forward({ sessionId, method, params }); };
  let closed = false;
  const proxy = startProxy().catch(() => null);
  const close = () => {
    if (closed) return;
    closed = true;
    void proxy.then(item => item?.stop());
    collector.close();
    // Touching a destroyed page's debugger aborts the whole process (a native check, not an exception): only a live page is detached.
    if (!contents.isDestroyed()) {
      try { contents.debugger.removeListener('message', onMessage); contents.debugger.removeListener('detach', onDetach); if (contents.debugger.isAttached()) contents.debugger.detach(); } catch { /* detached meanwhile */ }
    }
    if (!window.isDestroyed()) window.destroy();
  };
  window.on('close', close);
  window.on('closed', close);
  contents.once('destroyed', close);
  // The store hook rides on every new document, before the app creates its store: the Store tab reads it the way Redux DevTools' extension would, with no change in the app.
  const prepare = () => { void collector.enable(false); return contents.debugger.sendCommand('Runtime.addBinding', { name: STEP_BINDING }).catch(() => {}).then(() => contents.debugger.sendCommand('Page.addScriptToEvaluateOnNewDocument', { source: `${reduxHookScript};\n${STEPS}` })).catch(() => {}); };
  try {
    contents.debugger.on('message', onMessage);
    contents.debugger.attach('1.3');
  } catch { /* without the debugger the window still opens; the session simply has no app logs */ }
  // The debugger can be taken away from under the window (a process swap, DevTools opened on it): it is attached again, and the inspector is told to reconnect.
  // Closing the window also detaches the debugger, while the page is torn down and before the window counts as destroyed: re-attaching
  // then aborts the app. The re-attach waits one turn, when a closing page is already destroyed and a live one is not.
  const onDetach = () => setImmediate(() => reattach());
  /** One re-attach at a time: a call while one is under way (the page is driven many times a second) starts nothing, so the store hook goes in once and the inspector hears one restarting and one ready. */
  let reattaching = false;
  const reattach = (retries = RETRIES) => {
    if (closed || window.isDestroyed() || contents.isDestroyed()) { reattaching = false; return; }
    if (retries === RETRIES) { if (reattaching) return; reattaching = true; notify('restarting'); }
    for (let attempt = 0; attempt < 3 && !contents.isDestroyed() && !contents.debugger.isAttached(); attempt++) { try { contents.debugger.attach('1.3'); } catch { /* tried again below */ } }
    if (contents.isDestroyed() || !contents.debugger.isAttached()) { if (retries > 0) setTimeout(() => reattach(retries - 1), RETRY_MS).unref?.(); else reattaching = false; return; }
    reattaching = false;
    void restorePageSize(window);
    void prepare().then(() => { if (!closed) notify('ready'); });
  };
  contents.debugger.on('detach', onDetach);
  // A VPN's DNS may deny public names of its own zone: HTTPS goes through a loopback tunnel that resolves them (the app code is untouched).
  const gone = () => closed || window.isDestroyed() || contents.isDestroyed();
  const open = async () => {
    const item = await proxy;
    if (item && !gone()) await contents.session.setProxy({ proxyRules: `https=http://127.0.0.1:${item.port}` }).catch(() => {});
    // A page with no document yet has no renderer, and the debugger never answers it (no error, no reply): a blank document comes first.
    if (gone()) return;
    await window.loadURL('about:blank').catch(() => {});
    if (gone()) return;
    // The store hook must be in place before the app's document, but a protocol that stops answering can never keep the app from opening.
    if (contents.debugger.isAttached()) await Promise.race([prepare(), new Promise(resolve => setTimeout(resolve, HOOK_WAIT_MS))]);
    if (!gone()) await load();
  };
  let loading = false;
  const load = async () => { loading = true; try { await window.loadURL(url); } catch { /* ensureControl loads it again */ } finally { loading = false; } };
  // Asked for before the page is driven: a debugger that did not attach (or lost its attach and could not get it back at that moment) and a page whose load failed are fixed here, not left that way until the window closes.
  const ensureControl = () => {
    if (gone()) return;
    if (!contents.debugger.isAttached()) reattach();
    if (!loaded && !loading && started) void load();
  };
  let started = false;
  void open().then(() => { started = true; }, () => { started = true; });
  return { window, close, ready: () => loaded, inspect: on => { inspecting = on; }, ensureControl };
}
