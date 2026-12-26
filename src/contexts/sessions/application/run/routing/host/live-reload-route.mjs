import { nativeBuildKey } from '../../../../../build/infrastructure/artifacts/build-cache.mjs';
import { shareEntryPath } from '../../../../../device-route/domain/share.mjs';
import { deviceAudience, routePort } from '../device/device-routes.mjs';
import { LIVE_RELOAD_ACCESS_MS } from '../device/device-routes.constants.mjs';

/** The route through which the installed app loads the project's server. */
export function createLiveReloadRoute({ buildCache, deviceRoute, hostFor, hostProfile, moveBridges, openRoutes, routeExpired, shareProxy, startHostServer, watchDeviceReach }) {
  /** The route through which the installed app loads the dev server, at the address that device can reach. */
  async function startNativeLiveReload(entry, intent, target, context, early) {
    // Without a web server for this environment the app is installed packaged, with no Live Reload (the plan said so).
    const webProfile = await hostProfile(intent, context);
    if (!webProfile) return null;
    const routes = await openRoutes(entry, intent, target, context, await hostFor(entry, intent, target));
    const { physical } = deviceAudience(intent, target, routes.choice);
    const { peers, hosts, servers, agent, observe, bindOf, boundPort, endpoint, remoteUrls } = routes;
    const { serving, port: serverPort } = early ?? await startHostServer(entry, intent, webProfile, context);
    // Port and token repeat between sessions because they are compiled into the app, and a new one would force a rebuild.
    const port = routePort(serverPort);
    const addressFor = bound => [deviceAudience(intent, target, routes.choice).audience, routes.choice?.host ?? 'loopback', bound, ...remoteUrls].join('|');
    const known = port ? await buildCache.find(nativeBuildKey({ inputs: (await entry.nativeInputsFor(true)).digest, liveAddress: addressFor(port) })) : null;
    const openLive = async (choice, listenPort, kept) => {
      const proxy = entry.liveProxy = await shareProxy({ targetPort: serverPort, ttlMs: LIVE_RELOAD_ACCESS_MS, onExpire: () => routeExpired(entry), port: listenPort, devices: peers, hosts, servers, observe, agent, ...bindOf(choice),
        ...(kept ? { token: kept } : {}) });
      const undo = await deviceRoute(entry, target, choice, boundPort(proxy)), stopProxy = proxy.stop;
      if (undo) proxy.stop = async () => { await undo(); await stopProxy(); };
    };
    await openLive(routes.choice, port, known?.liveToken);
    const liveBound = boundPort(entry.liveProxy);
    if (routes.choice) await watchDeviceReach(entry, routes.choice);
    const address = addressFor(liveBound);
    const { url } = endpoint(liveBound, shareEntryPath(entry.liveProxy.token));
    // The Mac's network changed: the route listens at the new address again (same port and token) and the address the app must point at is returned.
    // Port and token are kept apart from the open route: an attempt that failed midway is tried again with the same ones, the only ones the installed app knows.
    const { token } = entry.liveProxy;
    entry.rebindRoutes = physical ? async next => {
      routes.choice = next;
      const old = entry.liveProxy;
      entry.liveProxy = null;
      await old?.stop().catch(() => {});
      peers.clear(); hosts.clear();
      await openLive(next, liveBound, token);
      await moveBridges(entry, routes, context, next);
      entry.hostChoice = next;
      const bound = boundPort(entry.liveProxy);
      return { serving, url: endpoint(bound, shareEntryPath(token)).url, address: addressFor(bound), token };
    } : null;
    return { serving, url, address, token };
  }

  return { startNativeLiveReload };
}
