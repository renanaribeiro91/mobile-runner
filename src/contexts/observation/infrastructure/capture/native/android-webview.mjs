import { createCollector } from '../collection/cdp-collector.mjs';
import { createPageChannel } from '../page/page-channel.mjs';
import { reduxHookScript } from '../../inspector/state/redux-hook.mjs';
import { onDevice } from '../../../../devices/infrastructure/android/adb/adb-address.mjs';

const SOCKET = /@?webview_devtools_remote_(\d+)/g;
const POLL_MS = 2000;
// Nothing tells when an app opens its DevTools socket, so it is looked for again, each time a little later (up to this many times `pollMs`) while there is none; a new or changed app process goes back to `pollMs`, so its first seconds are not lost.
const BACKOFF_FACTOR = 2;
const ATTACH_MS = 15000;
// The app is open but its WebView offers no DevTools socket this many polls in a row: it is not debuggable.
const SILENT_POLLS = 5;
const wait = (ms, signal) => new Promise(resolve => { const timer = setTimeout(resolve, ms); signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true }); });

/** The DevTools sockets an Android device lists, by app pid (`@webview_devtools_remote_<pid>`). */
export const devtoolsPids = listing => [...listing.matchAll(SOCKET)].map(match => match[1]);

/** A CDP connection over a WebSocket: commands resolve with their result, other messages go to the page channel's subscribers. */
export function connectCdp(url, WebSocketImpl = WebSocket) {
  const socket = new WebSocketImpl(url);
  const waiting = new Map();
  let next = 0;
  const page = createPageChannel((method, params) => new Promise((resolve, reject) => { const id = ++next; waiting.set(id, { resolve, reject }); try { socket.send(JSON.stringify({ id, method, params })); } catch (error) { waiting.delete(id); reject(error); } }));
  const opened = new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error('CDP_ATTACH_FAILED')), { once: true });
  });
  const closed = new Promise(resolve => socket.addEventListener('close', resolve, { once: true }));
  socket.addEventListener('message', event => {
    let message;
    try { message = JSON.parse(String(event.data)); } catch { return; }
    if (message.id !== undefined) { const call = waiting.get(message.id); waiting.delete(message.id); message.error ? call?.reject(new Error(message.error.message)) : call?.resolve(message.result); }
    else page.dispatch(message.method, message.params);
  });
  closed.then(() => { for (const call of waiting.values()) call.reject(new Error('CDP_DISCONNECTED')); waiting.clear(); });
  return {
    opened, closed, page,
    close: () => { try { socket.close(); } catch { /* already closed */ } },
  };
}

/**
 * Records what the Capacitor app prints and requests on an Android device, for as long as the session runs: finds the app's
 * WebView DevTools socket, forwards it to a local port, reads it with the shared collector and removes the forward when it
 * stops. If the app restarts (new pid) it connects again by itself.
 * @param {{ adb: string, serial: string, appId: string, run(file: string, args: string[], timeout?: number): Promise<string>, record(events: object[]): void,
 *   log?(message: string): void, onPage?(attached: boolean): void, onUnavailable?(reason: 'not-debuggable'): void, signal?: AbortSignal, fetchJson?(url: string): Promise<any>, WebSocketImpl?: any, pollMs?: number }} options
 */
export function startAndroidObserver({ adb, serial, appId, run, record, log = () => {}, onPage = () => {}, onUnavailable = () => {}, signal, fetchJson = url => fetch(url, { signal: AbortSignal.timeout(ATTACH_MS) }).then(response => response.json()), WebSocketImpl, pollMs = POLL_MS }) {
  const stopped = new AbortController();
  let current, lastPid, silent = 0, told = false, seenPids;
  const adbRun = (...args) => run(adb, [...onDevice(serial), ...args], 10000);

  /** The app's processes, and whether it (re)opened or changed process since the last look: then it is looked at again at the base rate. */
  async function findApp() {
    const pids = (await adbRun('shell', 'pidof', appId).catch(() => '')).trim().split(/\s+/).filter(Boolean);
    const reopened = pids.join(',') !== seenPids;
    seenPids = pids.join(',');
    return { pids, reopened };
  }
  /** The process whose WebView can be read. An app open without one, time after time, does not let itself be read. */
  async function findSocket(pids) {
    const pid = devtoolsPids(await adbRun('shell', 'cat', '/proc/net/unix')).find(item => pids.includes(item));
    silent = pids.length && !pid ? silent + 1 : 0;
    if (!silent) told = false;
    else if (silent >= SILENT_POLLS && !told) { told = true; onUnavailable('not-debuggable'); }
    return pid;
  }
  async function findPage(port) {
    const pages = (await fetchJson(`http://127.0.0.1:${port}/json`)).filter(target => target.type === 'page' && target.webSocketDebuggerUrl);
    return pages.find(target => /^https?:/.test(target.url ?? '')) ?? pages[0];
  }

  /** Opens the page's connection and starts collecting; stopping, or a socket that never answers, closes it: nothing here waits forever. */
  async function attach(page, port) {
    const connection = connectCdp(page.webSocketDebuggerUrl.replace(/^ws:\/\/[^/]+/, `ws://127.0.0.1:${port}`), WebSocketImpl);
    const close = () => connection.close();
    stopped.signal.addEventListener('abort', close, { once: true });
    if (stopped.signal.aborted) close();
    const attaching = setTimeout(close, ATTACH_MS);
    try {
      await connection.opened;
      const collector = createCollector({ command: connection.page.command, emit: record });
      connection.page.subscribe(collector.onMessage);
      await collector.enable(false);
      // The store hook rides on every document the page opens from here on (the Live Reload route puts it in the first one).
      await connection.page.command('Page.addScriptToEvaluateOnNewDocument', { source: reduxHookScript }).catch(() => {});
      return { connection, collector };
    } catch (error) { close(); throw error; }
    finally { clearTimeout(attaching); }
  }

  /** Records one page until its connection closes; true when there was one. */
  async function observe(pid, port) {
    const page = await findPage(port);
    if (!page) return false;
    const { connection, collector } = await attach(page, port);
    current = connection.page;
    onPage(true);
    if (pid !== lastPid) log(lastPid ? 'O app reiniciou: voltei a registrar o console e a rede dele.' : 'Registrando o console e a rede do app no aparelho.');
    lastPid = pid;
    await connection.closed;
    current = undefined;
    onPage(false);
    collector.close();
    return true;
  }

  const done = (async () => {
    let pause = pollMs;
    while (!stopped.signal.aborted && !signal?.aborted) {
      let port, attached = false, reopened = false;
      try {
        const app = await findApp();
        reopened = app.reopened;
        const pid = await findSocket(app.pids);
        if (pid) {
          // `tcp:0` lets adb pick a free port and print it.
          port = Number((await adbRun('forward', 'tcp:0', `localabstract:webview_devtools_remote_${pid}`)).trim());
          attached = await observe(pid, port);
        }
      } catch { /* the app or the device is not ready: try again */ }
      finally { if (port) await adbRun('forward', '--remove', `tcp:${port}`).catch(() => {}); }
      pause = attached || reopened ? pollMs : Math.min(pause * 2, pollMs * BACKOFF_FACTOR);
      await wait(pause, stopped.signal);
    }
  })();
  return { async stop() { stopped.abort(); await done; }, /** The page connection while the app's WebView is attached. */ page: () => current };
}
