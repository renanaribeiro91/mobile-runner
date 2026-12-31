import { randomUUID } from 'node:crypto';
import { createCollector } from '../../collection/collector/cdp-collector.mjs';
import { createPageChannel } from '../../page/delivery/page-channel.mjs';
import { wait } from '../connection/wait.mjs';
import { wirChannel } from './ios-inspector-socket.mjs';
import { createPageTarget } from './ios-page-target.mjs';
import { APPS_MS, POLL_MS, BACKOFF_FACTOR, COMMAND_TIMEOUT_MS, FIRST, LISTING_MS, RECONNECTED, REOPENED, RETURN_MS } from './ios-inspector.constants.mjs';

const isWebPage = page => !page.WIRTypeKey || /WebPage|Page|JavaScript/i.test(page.WIRTypeKey);

/**
 * Records what the Capacitor app prints and requests inside an iPhone or Simulator WebView through Apple's Web Inspector,
 * for as long as the session runs, into the same collector as the browser window and Android. `openSocket` yields the
 * transport (Simulator unix socket, or the device through usbmuxd). While nothing attaches, `onUnavailable(reason)` is told each time the reason changes:
 * `transport` (the inspector could not be opened), `cable` (the device is not on the cable, the only path to its inspector), `no-app` (the inspector does not list the app: Web Inspector off or the app closed) or `no-page`
 * (the app is listed but its WebView has not loaded a page yet). Recording starts by itself as soon as the page appears.
 * `appPid` tells the app's process in a Simulator, whose inspector does not list bundle ids.
 * @param {{ openSocket(): Promise<import('node:net').Socket>, bundleId: string, appPid?(): Promise<string | undefined>, record(events: object[]): void, log?(message: string): void,
 *   onUnavailable?(reason: 'transport' | 'cable' | 'no-app' | 'no-page'): void, onPage?(attached: boolean): void, signal?: AbortSignal, pollMs?: number, settleMs?: number, findTries?: number, commandTimeoutMs?: number }} options
 */
export function startIosObserver({ openSocket, bundleId, appPid = async () => undefined, record, log = () => {}, onUnavailable = () => {}, onPage = () => {}, signal, pollMs = POLL_MS, settleMs = 1500, findTries = 900, commandTimeoutMs = COMMAND_TIMEOUT_MS }) {
  const stopped = new AbortController();
  if (signal?.aborted) stopped.abort(); else signal?.addEventListener('abort', () => stopped.abort(), { once: true });
  /** @type {string | undefined} How the last page ended: the app `closed` or the connection `dropped`. */
  let left;
  let reported = false, told, current;
  /** The app's id in the inspector, looked for until it shows up. The Simulator names apps `process-<name>` instead of their bundle id, and some of Apple's own services come that way too: then the process says which is ours. Without it, the app that is not Apple's is, but only when it is the only one and came without its own id: one that says another id is another app. */
  async function findApp(apps) {
    let asked, pid;
    for (let tries = 0; tries < findTries && !stopped.signal.aborted; tries++) {
      await wait(APPS_MS, stopped.signal);
      const named = [...apps].find(([, app]) => app.WIRApplicationBundleIdentifierKey === bundleId);
      if (named) return named[0];
      const others = [...apps.keys()].filter(id => !/com\.apple\./.test(apps.get(id).WIRApplicationBundleIdentifierKey ?? ''));
      // Asked again only when the listing changes: it is a new process on the Mac each time.
      if (others.length && asked !== others.join()) { asked = others.join(); pid = await appPid(); }
      const ours = pid ? others.find(id => id === `PID:${pid}`) : others.length === 1 && apps.get(others[0]).WIRApplicationBundleIdentifierKey?.startsWith('process-') !== false ? others[0] : undefined;
      if (ours) return ours;
    }
    return undefined;
  }

  /** One opening of the app, over a channel that outlives it: from the page showing up to the app closing or the channel dropping. */
  async function followApp({ channel, connection, apps, listen }) {
    const sender = randomUUID().toUpperCase();
    let appId, pageId, page, foundPage, foundTarget, appClosed, collector;
    const listed = new Promise(resolve => { foundPage = resolve; }), targeted = new Promise(resolve => { foundTarget = resolve; }), closed = new Promise(resolve => { appClosed = resolve; });
    const addressed = extra => ({ WIRConnectionIdentifierKey: connection, WIRApplicationIdentifierKey: appId, ...extra });
    const enable = () => collector.enable(true);
    const target = createPageTarget({
      commandTimeoutMs, dead: () => channel.close(),
      write: message => channel.send('_rpc_forwardSocketData:', addressed({ WIRPageIdentifierKey: pageId, WIRSenderKey: sender, WIRSocketDataKey: Buffer.from(JSON.stringify(message)) })),
      onTarget() { foundTarget(); void enable(); if (current === shared) onPage(true); },
      onTargetGone() { if (current === shared) onPage(false); },
      onEvent: (method, params) => shared.dispatch(method, params),
    });
    const shared = createPageChannel(target.send);
    collector = createCollector({ command: shared.command, emit: record });
    shared.subscribe(collector.onMessage);
    listen((selector, argument) => {
      target.alive();
      if (!appId || argument.WIRApplicationIdentifierKey !== appId) return;
      if (selector === '_rpc_applicationDisconnected:') appClosed();
      else if (selector === '_rpc_applicationSentListing:') {
        // An app with several pages (Safari with tabs) lists the oldest first: the newest is the one the person just opened.
        page ??= Object.values(argument.WIRListingKey ?? {}).filter(isWebPage).at(-1);
        if (page) foundPage();
      } else if (selector === '_rpc_applicationSentData:') target.receive(Buffer.from(argument.WIRMessageDataKey ?? '').toString('utf8'));
    });
    const ended = Promise.race([closed.then(() => 'closed'), channel.closed.then(() => 'dropped')]);
    void ended.then(target.close);
    appId = await findApp(apps);
    if (!appId) return 'no-app';
    for (const end = Date.now() + pollMs; !page && Date.now() < end && !stopped.signal.aborted;) {
      channel.send('_rpc_forwardGetListing:', addressed());
      await Promise.race([listed, wait(LISTING_MS, stopped.signal)]);
    }
    if (!page) return 'no-page';
    pageId = page.WIRPageIdentifierKey;
    channel.send('_rpc_forwardSocketSetup:', addressed({ WIRPageIdentifierKey: pageId, WIRSenderKey: sender, WIRAutomaticallyPause: false }));
    // Older builds send no target: after a moment the page is driven directly.
    await Promise.race([targeted, ended, wait(settleMs, stopped.signal)]);
    if (target.direct()) await enable();
    reported = true;
    current = shared;
    onPage(true);
    log(left === 'closed' ? REOPENED : left ? RECONNECTED : FIRST);
    left = await ended;
    // Only the page's own target going away is a lost page: when the inspector connection drops the app's page keeps running, and the next attach reports it again.
    current = undefined;
    collector.close();
    return 'attached';
  }

  /** The channel stays open while the app closes and opens again: it is what tells of the new opening at once, before the app's first request. */
  async function attach() {
    const channel = wirChannel(await openSocket()), apps = new Map(), connection = randomUUID().toUpperCase(), close = () => channel.close();
    let hear = () => {}, dropped = false, outcome;
    stopped.signal.addEventListener('abort', close, { once: true });
    void channel.closed.then(() => { dropped = true; stopped.signal.removeEventListener('abort', close); });
    channel.onMessage = (selector, argument) => {
      if (selector === '_rpc_reportConnectedApplicationList:' || selector === '_rpc_applicationConnected:') {
        const list = argument.WIRApplicationDictionaryKey ?? { [argument.WIRApplicationIdentifierKey]: argument };
        for (const [id, app] of Object.entries(list)) apps.set(id, app);
      } else if (selector === '_rpc_applicationDisconnected:') apps.delete(argument.WIRApplicationIdentifierKey);
      hear(selector, argument);
    };
    channel.send('_rpc_reportIdentifier:', { WIRConnectionIdentifierKey: connection });
    channel.send('_rpc_getConnectedApplications:', { WIRConnectionIdentifierKey: connection });
    do { outcome = await followApp({ channel, connection, apps, listen: heard => { hear = heard; } }); } while (outcome === 'attached' && left === 'closed' && !dropped && !stopped.signal.aborted);
    close();
    return outcome;
  }
  const done = (async () => {
    let pause = pollMs, previous;
    while (!stopped.signal.aborted) {
      let outcome = 'transport';
      try { outcome = await attach(); } catch (error) { if (/** @type {any} */ (error)?.message === 'DEVICE_NOT_CONNECTED') outcome = 'cable'; }
      if (outcome !== 'attached' && !reported && outcome !== told && !stopped.signal.aborted) { told = outcome; onUnavailable(outcome); }
      const changed = outcome !== previous; previous = outcome;
      pause = outcome === 'attached' ? Math.min(RETURN_MS, pollMs) : changed ? pollMs : Math.min(pause * 2, pollMs * BACKOFF_FACTOR);
      await wait(pause, stopped.signal);
    }
  })();
  return { async stop() { stopped.abort(); await done; }, /** The page connection while the app's WebView is attached. */ page: () => current };
}
