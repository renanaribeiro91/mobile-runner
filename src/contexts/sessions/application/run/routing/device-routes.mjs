import { setTimeout as delay } from 'node:timers/promises';
import { IOS_REVERSE } from '../../../../device-route/infrastructure/host/device-host.mjs';
import { errorMessages } from '../../../../../shared/domain/errors/error-messages.mjs';
import { endpointFor } from '../../../../../shared/domain/network/network-endpoint.mjs';
import { routeObserveScript } from '../../../../observation/infrastructure/capture/page/page-bootstrap.mjs';
import { createAgentRegistry } from '../../../../observation/infrastructure/inspector/connection/agent-link.mjs';
import { agentPage } from '../../../../observation/infrastructure/inspector/connection/agent-page.mjs';
import { LIVE_RELOAD_CODES } from '../../../../source/domain/live-reload.mjs';
import { isRunning } from '../../../../../shared/domain/sessions/session-states.mjs';

export const LIVE_RELOAD_ACCESS_MS = 12 * 60 * 60 * 1000;
const TUNNEL_CLOSE_MS = 3000;
const TUNNEL_RETRY_MS = 60000;
const TUNNEL_MAX_RETRY_MS = 600000;
const LIVE_RELOAD_PORT_OFFSET = 10000;
export const remoteRequests = entry => entry.remoteProxies.reduce((total, proxy) => total + proxy.requests(), 0);

// A stable route port keeps the compiled app reusable; ephemeral dev ports fall back to any free port.
export const routePort = port => (port + LIVE_RELOAD_PORT_OFFSET < 65536 ? port + LIVE_RELOAD_PORT_OFFSET : 0);

// Every Android the adb sees (emulator, cable, wireless debugging) reaches this Mac through `adb reverse`: loopback is a secure context for the WebView and the route ignores the network and the VPN.
// A physical iPhone reaches it through the relay of the Runner's agent on the phone when that runs (`ios-reverse`, loopback like adb reverse), else over the LAN.
export function deviceAudience(intent, target, choice) {
  const viaAdb = intent.platform === 'android';
  const audience = viaAdb ? 'android-adb-reverse' : choice?.kind === 'ios-reverse' ? 'ios-device-reverse' : target.physical ? 'physical-device' : 'ios-simulator';
  return { audience, viaAdb, physical: audience === 'physical-device' };
}

/** How the device reaches this computer: adb reverse, the iPhone's tunnel, the local network or the Simulator. */
export function createDeviceRoutes({ deviceHost, inspectorAgentSource, openIosReverse, persistExtra, phase, reverse, routed, runnerNote, shareProxy }) {
  /** The route closes after its time limit: the session keeps running, so the device must be told it lost the app. */
  function routeExpired(entry) {
    if (!isRunning(entry.state)) return;
    void persistExtra(entry, { liveIssue: LIVE_RELOAD_CODES.expired }).catch(() => {});
    void entry.noteReach?.('warn', 'DEVICE_ROUTE_EXPIRED', errorMessages.DEVICE_ROUTE_EXPIRED);
  }

  /**
   * Where the device reaches this Mac: null for a Simulator (it shares the Mac's network), adb reverse for every Android. A physical iPhone goes over the LAN while it works;
   * its tunnel takes over when no address of the network reaches it or when the app never arrived through the one chosen (`lanSilent`), and stays: it depends on no network.
   */
  async function hostFor(entry, intent, target) {
    if (intent.platform === 'android') return deviceHost({ usb: true });
    if (!target.physical) return null;
    if (entry.hostChoice?.kind === 'ios-reverse') return entry.hostChoice;
    if (entry.lanSilent && await iosReverseOf(entry, target)) return IOS_REVERSE;
    return deviceHost({ reverse: () => iosReverseOf(entry, target) });
  }

  /** The session's tunnel to the iPhone, opened once: the agent starts for it (built the first time). When it cannot run the log says why, once, and it is tried again later, waiting longer each time. */
  async function iosReverseOf(entry, target) {
    if (!openIosReverse || entry.stopRequested || Date.now() < (entry.tunnelRetryAt ?? 0)) return false;
    entry.iosReverse ??= (async () => {
      if (!entry.tunnelFailures) await phase(entry, 'DEVICE_TUNNEL', 'Abrindo o túnel do iPhone até este computador pelo agente do aparelho (na primeira vez o agente é compilado, o que leva alguns minutos).');
      return openIosReverse(entry.id, target.id, { onState: state => void runnerNote(entry, state === 'down' ? 'warn' : 'info', state === 'down' ? 'IOS_REVERSE_DOWN' : 'IOS_REVERSE_BACK', errorMessages[state === 'down' ? 'IOS_REVERSE_DOWN' : 'IOS_REVERSE_BACK']) });
    })().catch(async error => {
      const reason = error?.details?.reason ?? error?.code ?? '', failures = entry.tunnelFailures ?? 0;
      entry.iosReverse = null;
      entry.tunnelFailures = failures + 1;
      entry.tunnelRetryAt = Date.now() + Math.min(TUNNEL_RETRY_MS * 2 ** failures, TUNNEL_MAX_RETRY_MS);
      if (!failures) await runnerNote(entry, 'warn', 'IOS_REVERSE_UNAVAILABLE', `${errorMessages.IOS_REVERSE_UNAVAILABLE}${reason ? ` Motivo: ${reason}.` : ''}`);
      return null;
    });
    return Boolean(await entry.iosReverse);
  }

  /** A port of this Mac made reachable from the device over the channel of its route (adb reverse, the iPhone's tunnel); the undo, or null when the route is the network. */
  async function deviceRoute(entry, target, choice, port) {
    if (choice?.kind === 'adb-reverse') return reverse(entry, target.id, port);
    if (choice?.kind === 'ios-reverse') return (await entry.iosReverse).add(port);
    return null;
  }

  /** The linked projects' bridges listen at the new route's address (same port and token), and the app's variables that point at them are rewritten for the build that follows. */
  async function moveBridges(entry, routes, context, next) {
    routes.choice = next;
    // Each one takes its place as it opens: when one fails, the next attempt knows the ones already open.
    await Promise.all((entry.remoteProxies ?? []).map(async proxy => {
      const moved = await proxy.reopen(next);
      if (!entry.remoteProxies.includes(proxy)) { await moved.stop().catch(() => {}); return; }
      entry.remoteProxies = entry.remoteProxies.map(item => item === proxy ? moved : item);
    }));
    routes.remoteUrls.length = 0;
    for (const link of entry.linked.filter(item => item.source !== 'published')) {
      const proxy = entry.remoteProxies.find(item => item.repositoryId === link.repositoryId);
      if (!proxy) continue;
      const bridged = routes.endpoint(routes.boundPort(proxy), proxy.remotePath).url;
      routes.remoteUrls.push(bridged);
      context.env[link.input.variable] = bridged;
    }
  }

  // Device routes are LAN exposure: they close first and on every path, even when stopping the process fails.
  async function closeRoutes(entry) {
    entry.stopHostWatch?.(); entry.stopHostWatch = null;
    const proxies = [entry.liveProxy, ...(entry.remoteProxies ?? []), entry.observerEndpoint];
    entry.liveProxy = null; entry.remoteProxies = []; entry.observerEndpoint = null;
    for (const proxy of proxies) await proxy?.stop().catch(() => {});
    const tunnel = entry.iosReverse; entry.iosReverse = null;
    // A tunnel still being opened (its agent may be building) closes when it is ready, without holding the end of the session.
    await Promise.race([Promise.resolve(tunnel).then(open => open?.close()).catch(() => {}), delay(TUNNEL_CLOSE_MS, undefined, { ref: false })]);
  }

  /** How the device reaches this Mac, and the bridges through which it reaches the linked projects that run here: the same for a Live Reload app and for the packaged app the Runner falls back to. */
  async function openRoutes(entry, intent, target, context, choice) {
    const at = host => deviceAudience(intent, target, host);
    const routes = { choice, peers: new Set(), hosts: new Set(), servers: new Map(), remoteUrls: [],
      // Loopback is a channel only this Mac and the device's channel reach (adb reverse, the iPhone's tunnel, the Simulator): the device's address tells nothing there.
      // What goes over the air to an iPhone travels compressed; adb reverse and the Simulator are already this Mac's speed.
      bindOf: host => at(host).physical ? { address: host.bind, compress: true, ...(host.host ? { advertise: host.host } : {}) } : { address: '127.0.0.1', trustedChannel: true, compress: host?.kind === 'ios-reverse' },
      boundPort: proxy => Number(new URL(proxy.url).port),
      endpoint: (port, urlPath) => endpointFor({ audience: at(routes.choice).audience, port, path: urlPath, lanAddress: routes.choice?.host }) };
    // Dev servers may only listen on IPv6 localhost, which no device alias reaches: session routes bridge them.
    entry.livePeers = routes.peers;
    routes.agent = entry.agent ??= createAgentRegistry({ source: async () => agentPage(await inspectorAgentSource()) });
    // The route reports what the app does through it (its requests, and its console and other hosts through the page script); the inspector, when attached, already sees all of it.
    routes.observe = { onEvents: events => routed(entry, events), script: routeObserveScript };
    entry.remoteProxies = [];
    // One bridge per link, through which the device reaches that provider; switching a link to the published address closes it and back opens it again.
    // `reopen(next)` listens again at the address of a new route (same port and token) when the Mac's network changes.
    entry.openBridge = async ({ repositoryId, remoteUrl }) => {
      const remote = new URL(remoteUrl);
      const open = async (at, token) => {
        const proxy = await shareProxy({ targetPort: Number(remote.port), ttlMs: LIVE_RELOAD_ACCESS_MS, onExpire: () => routeExpired(entry),
          port: routePort(Number(remote.port)), devices: routes.peers, hosts: routes.hosts, servers: routes.servers, observe: routes.observe, agent: routes.agent, ...routes.bindOf(at), ...(token ? { token } : {}) });
        Object.assign(proxy, { repositoryId, remotePath: remote.pathname, reopen: async next => { await proxy.stop().catch(() => {}); return open(next, proxy.token); } });
        const undo = await deviceRoute(entry, target, at, routes.boundPort(proxy)).catch(async error => { await proxy.stop().catch(() => {}); throw error; });
        if (undo) { const stopProxy = proxy.stop; proxy.stop = async () => { await undo(); await stopProxy(); }; }
        return proxy;
      };
      const proxy = await open(routes.choice);
      entry.remoteProxies.push(proxy);
      return routes.endpoint(routes.boundPort(proxy), remote.pathname).url;
    };
    entry.closeBridge = async repositoryId => {
      const closing = entry.remoteProxies.filter(proxy => proxy.repositoryId === repositoryId);
      entry.remoteProxies = entry.remoteProxies.filter(proxy => proxy.repositoryId !== repositoryId);
      for (const proxy of closing) await proxy.stop().catch(() => {});
    };
    for (const link of entry.linked.filter(item => item.source !== 'published')) {
      const bridged = await entry.openBridge(link);
      routes.remoteUrls.push(bridged);
      context.env[link.input.variable] = bridged;
    }
    return routes;
  }

  return { routeExpired, hostFor, deviceRoute, openRoutes, moveBridges, closeRoutes };
}
