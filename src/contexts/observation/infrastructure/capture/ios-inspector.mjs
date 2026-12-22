import net from 'node:net';
import { randomUUID } from 'node:crypto';
import { createCollector } from './cdp-collector.mjs';
import { createPageChannel } from './page-channel.mjs';
import { RunnerError } from '../../../../shared/domain/errors.mjs';
import { decodeBinary, encodeBinary } from '../../../../shared/text/plist.mjs';

const POLL_MS = 2000;
// Nothing tells when an app opens its inspector, so it is looked for again, each time a little later (up to this many times `pollMs`) while it does not attach; a change of what is found (the app opened, its page appeared) goes back to `pollMs`.
const BACKOFF_FACTOR = 2;
const COMMAND_TIMEOUT_MS = 5000;
const wait = (ms, signal) => new Promise(resolve => { const timer = setTimeout(resolve, ms); signal?.addEventListener('abort', () => { clearTimeout(timer); resolve(); }, { once: true }); });

/** The Simulator's Web Inspector socket: launchd_sim holds `com.apple.webinspectord_sim.socket` under /private/var/tmp (older macOS: /private/tmp). With a `pid`, only the one that launchd_sim process holds. */
export const simulatorSocketPaths = (listing, pid) => [...new Set(listing.split('\n').filter(line => pid === undefined || line.trim().split(/\s+/)[1] === pid)
  .flatMap(line => [...line.matchAll(/(\/private\/(?:var\/)?tmp\/com\.apple\.launchd\.[^\s]+\/com\.apple\.webinspectord_sim\.socket)/g)].map(match => match[1])))];

/** The launchd_sim process of one Simulator: every booted Simulator has its own, and its command line names the device folder. */
export const simulatorLaunchdPid = (processes, udid) => processes.split('\n').map(line => /^\s*(\d+)\s+(.*)$/.exec(line))
  .find(found => found && /\blaunchd_sim\b/.test(found[2]) && found[2].includes(`/Devices/${udid}/`))?.[1];

/** Opens the inspector socket of the Simulator `udid` (`lsof -aUc launchd_sim` names the sockets of all of them); without `udid`, the first one. Another Simulator's socket is never used. */
export async function openSimulatorSocket(run, { udid, lsof = '/usr/sbin/lsof', ps = '/bin/ps' } = {}) {
  const listing = await run(lsof, ['-aUc', 'launchd_sim']).catch(() => '');
  const pid = udid ? simulatorLaunchdPid(await run(ps, ['-axww', '-o', 'pid=,command=']).catch(() => ''), udid) : undefined;
  const [path] = udid && !pid ? [] : simulatorSocketPaths(listing, pid);
  if (!path) throw new Error('INSPECTOR_UNAVAILABLE');
  return new Promise((resolve, reject) => { const socket = net.createConnection(path); socket.once('connect', () => resolve(socket)); socket.once('error', reject); });
}

/** Web Inspector messages are a 4-byte length and a binary plist: `{ __selector, __argument }`. */
export function wirChannel(socket) {
  let chunks = [], size = 0, handler = () => {};
  socket.resume();
  // A message can arrive in hundreds of chunks: they are joined once, when the whole message is there, never chunk by chunk.
  socket.on('data', chunk => {
    chunks.push(chunk); size += chunk.length;
    while (size >= 4) {
      if (chunks[0].length < 4) chunks = [Buffer.concat(chunks)];
      const length = chunks[0].readUInt32BE(0);
      if (size < 4 + length) return;
      const all = chunks.length === 1 ? chunks[0] : Buffer.concat(chunks), body = all.subarray(4, 4 + length), rest = all.subarray(4 + length);
      chunks = rest.length ? [rest] : []; size = rest.length;
      try { const message = decodeBinary(body); handler(message.__selector, message.__argument ?? {}); } catch { /* a message this client does not read */ }
    }
  });
  return {
    send(selector, argument) { const body = encodeBinary({ __selector: selector, __argument: argument }); const head = Buffer.alloc(4); head.writeUInt32BE(body.length); socket.write(Buffer.concat([head, body])); },
    set onMessage(callback) { handler = callback; },
    closed: new Promise(resolve => { socket.once('close', resolve); socket.once('error', resolve); }),
    close() { socket.destroy(); },
  };
}

const isWebPage = page => !page.WIRTypeKey || /WebPage|Page|JavaScript/i.test(page.WIRTypeKey);

/**
 * Records what the Capacitor app prints and requests inside an iPhone or Simulator WebView through Apple's Web Inspector,
 * for as long as the session runs, into the same collector as the browser window and Android. `openSocket` yields the
 * transport (Simulator unix socket, or the device through usbmuxd). While nothing attaches, `onUnavailable(reason)` is told each time the reason changes:
 * `transport` (the inspector could not be opened), `cable` (the device is not on the cable, the only path to its inspector), `no-app` (the inspector does not list the app: Web Inspector off or the app closed) or `no-page`
 * (the app is listed but its WebView has not loaded a page yet). Recording starts by itself as soon as the page appears.
 * @param {{ openSocket(): Promise<import('node:net').Socket>, bundleId: string, record(events: object[]): void, log?(message: string): void,
 *   onUnavailable?(reason: 'transport' | 'cable' | 'no-app' | 'no-page'): void, onPage?(attached: boolean): void, signal?: AbortSignal, pollMs?: number, settleMs?: number, findTries?: number, commandTimeoutMs?: number }} options
 */
export function startIosObserver({ openSocket, bundleId, record, log = () => {}, onUnavailable = () => {}, onPage = () => {}, signal, pollMs = POLL_MS, settleMs = 1500, findTries = 225, commandTimeoutMs = COMMAND_TIMEOUT_MS }) {
  const stopped = new AbortController();
  if (signal?.aborted) stopped.abort(); else signal?.addEventListener('abort', () => stopped.abort(), { once: true });
  let announced = false, reported = false, told, current;
  async function attach() {
    const channel = wirChannel(await openSocket());
    stopped.signal.addEventListener('abort', () => channel.close(), { once: true });
    const connection = randomUUID().toUpperCase(), sender = randomUUID().toUpperCase();
    let appId, pageId, targetId, nextId = 0, resolveListing, collector, shared, heard = Date.now();
    const inner = new Map();
    void channel.closed.then(() => { for (const call of inner.values()) call.reject(new RunnerError('CDP_DISCONNECTED')); inner.clear(); });
    const listing = new Promise(resolve => { resolveListing = resolve; });
    const apps = new Map();
    const rawSend = message => channel.send('_rpc_forwardSocketData:', { WIRConnectionIdentifierKey: connection, WIRApplicationIdentifierKey: appId, WIRPageIdentifierKey: pageId, WIRSenderKey: sender,
      WIRSocketDataKey: Buffer.from(JSON.stringify(message)) });
    // From iOS 13 the page is a "target": commands travel wrapped and replies come back wrapped.
    // A reply that never comes (the page swapped during a navigation) fails the one command, as on Android, instead of holding every reading behind it.
    const send = (method, params = {}) => new Promise((resolve, reject) => {
      const id = ++nextId;
      const timer = setTimeout(() => {
        inner.delete(id); reject(new RunnerError('CDP_TIMEOUT'));
        // Nothing at all came from the phone while waiting: the link is dead (Wi-Fi dropped), so it is closed now and the attach loop reconnects instead of waiting minutes for TCP to notice.
        if (Date.now() - heard >= commandTimeoutMs) channel.close();
      }, commandTimeoutMs);
      inner.set(id, { resolve: value => { clearTimeout(timer); resolve(value); }, reject: error => { clearTimeout(timer); reject(error); } });
      if (targetId) rawSend({ id: ++nextId, method: 'Target.sendMessageToTarget', params: { targetId, message: JSON.stringify({ id, method, params }) } });
      else rawSend({ id, method, params });
    });
    shared = createPageChannel(send);
    const handle = message => {
      if (message.id !== undefined) { const call = inner.get(message.id); inner.delete(message.id); message.error ? call?.reject(new Error(message.error.message)) : call?.resolve(message.result); }
      // A page reports its frames as targets too: only the page itself is driven.
      else if (message.method === 'Target.targetCreated') { const info = message.params.targetInfo; if (!info?.isProvisional && (info?.type ?? 'page') === 'page') { targetId = info.targetId; void enable(); if (current) onPage(true); } }
      else if (message.method === 'Target.didCommitProvisionalTarget') { targetId = message.params.newTargetId; void enable(); if (current) onPage(true); }
      // The page's own process ended (the WebContent crashed): a navigation commits its new target first, so only the target in use going away is a lost page.
      else if (message.method === 'Target.targetDestroyed' && message.params.targetId === targetId) { if (current) onPage(false); }
      else if (message.method === 'Target.dispatchMessageFromTarget') { try { handle(JSON.parse(message.params.message)); } catch { /* not JSON */ } }
      else shared.dispatch(message.method, message.params);
    };
    const enable = () => collector?.enable(true);
    collector = createCollector({ command: shared.command, emit: record });
    shared.subscribe(collector.onMessage);
    channel.onMessage = (selector, argument) => {
      heard = Date.now();
      if (selector === '_rpc_reportConnectedApplicationList:' || selector === '_rpc_applicationConnected:') {
        const list = argument.WIRApplicationDictionaryKey ?? { [argument.WIRApplicationIdentifierKey]: argument };
        for (const [id, app] of Object.entries(list)) apps.set(id, app);
      } else if (selector === '_rpc_applicationDisconnected:' && argument.WIRApplicationIdentifierKey === appId) channel.close();
      else if (selector === '_rpc_applicationSentListing:' && argument.WIRApplicationIdentifierKey === appId) resolveListing(Object.values(argument.WIRListingKey ?? {}));
      else if (selector === '_rpc_applicationSentData:') { try { handle(JSON.parse(Buffer.from(argument.WIRMessageDataKey).toString('utf8'))); } catch { /* not JSON */ } }
    };
    channel.send('_rpc_reportIdentifier:', { WIRConnectionIdentifierKey: connection });
    channel.send('_rpc_getConnectedApplications:', { WIRConnectionIdentifierKey: connection });
    for (let tries = 0; tries < findTries && !appId && !stopped.signal.aborted; tries++) {
      await wait(200, stopped.signal);
      // The Simulator names apps `process-<name>` instead of their bundle id: then the app that is not Apple's is ours, but only when it is the only one.
      const others = [...apps].filter(([, app]) => !/com\.apple\./.test(app.WIRApplicationBundleIdentifierKey ?? ''));
      appId = ([...apps].find(([, app]) => app.WIRApplicationBundleIdentifierKey === bundleId) ?? (others.length === 1 ? others[0] : undefined))?.[0];
    }
    if (!appId) { channel.close(); return 'no-app'; }
    channel.send('_rpc_forwardGetListing:', { WIRConnectionIdentifierKey: connection, WIRApplicationIdentifierKey: appId });
    const pages = await Promise.race([listing, wait(2000, stopped.signal).then(() => [])]);
    // An app with several pages (Safari with tabs) lists the oldest first: the newest is the one the person just opened.
    const page = pages.filter(isWebPage).at(-1);
    if (!page) { channel.close(); return 'no-page'; }
    pageId = page.WIRPageIdentifierKey;
    channel.send('_rpc_forwardSocketSetup:', { WIRConnectionIdentifierKey: connection, WIRApplicationIdentifierKey: appId, WIRPageIdentifierKey: pageId, WIRSenderKey: sender, WIRAutomaticallyPause: false });
    // Older builds send no target: after a moment the page is driven directly.
    await wait(settleMs, stopped.signal);
    if (!targetId) await enable();
    reported = true;
    current = shared;
    onPage(true);
    log(announced ? 'A conexão do Mac com o inspetor do iPhone caiu e voltou: o console e a rede do app voltaram a ser registrados.' : 'Registrando o console e a rede do app no iPhone.');
    announced = true;
    await channel.closed;
    // Only the page's own target going away is a lost page: when the inspector connection drops the app's page keeps running, and the next attach reports it again.
    current = undefined;
    collector.close();
    return 'attached';
  }
  const done = (async () => {
    let pause = pollMs, previous;
    while (!stopped.signal.aborted) {
      let outcome = 'transport';
      try { outcome = await attach(); } catch (error) { if (/** @type {any} */ (error)?.message === 'DEVICE_NOT_CONNECTED') outcome = 'cable'; }
      if (outcome !== 'attached' && !reported && outcome !== told && !stopped.signal.aborted) { told = outcome; onUnavailable(outcome); }
      const changed = outcome !== previous; previous = outcome;
      pause = outcome === 'attached' || changed ? pollMs : Math.min(pause * 2, pollMs * BACKOFF_FACTOR);
      await wait(pause, stopped.signal);
    }
  })();
  return { async stop() { stopped.abort(); await done; }, /** The page connection while the app's WebView is attached. */ page: () => current };
}
