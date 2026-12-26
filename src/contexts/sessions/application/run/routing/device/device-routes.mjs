import { errorMessages } from '../../../../../../shared/domain/errors/error-messages.mjs';
import { endpointFor } from '../../../../../../shared/domain/network/network-endpoint.mjs';
import { routeObserveScript } from '../../../../../observation/infrastructure/capture/page/bootstrap/page-bootstrap.mjs';
import { createAgentRegistry } from '../../../../../observation/infrastructure/inspector/connection/agent-link.mjs';
import { agentPage } from '../../../../../observation/infrastructure/inspector/connection/agent-page.mjs';
import { LIVE_RELOAD_CODES } from '../../../../../source/domain/live-reload/live-reload.constants.mjs';
import { isRunning } from '../../../../../../shared/domain/sessions/states/session-states.mjs';
import { LIVE_RELOAD_PORT_OFFSET } from './device-routes.constants.mjs';
import { createDeviceChannel } from './device-channel.mjs';
import { createLinkedBridges } from '../host/linked-bridges.mjs';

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

  const { hostFor, deviceRoute, closeTunnel } = createDeviceChannel({ deviceHost, openIosReverse, phase, reverse, runnerNote });
  const { openBridges, moveBridges } = createLinkedBridges({ deviceRoute, routeExpired, routePort, shareProxy });

  // Device routes are LAN exposure: they close first and on every path, even when stopping the process fails.
  async function closeRoutes(entry) {
    entry.stopHostWatch?.(); entry.stopHostWatch = null;
    const proxies = [entry.liveProxy, ...(entry.remoteProxies ?? []), entry.observerEndpoint];
    entry.liveProxy = null; entry.remoteProxies = []; entry.observerEndpoint = null;
    for (const proxy of proxies) await proxy?.stop().catch(() => {});
    await closeTunnel(entry);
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
    await openBridges(entry, target, context, routes);
    return routes;
  }

  return { routeExpired, hostFor, deviceRoute, openRoutes, moveBridges, closeRoutes };
}
