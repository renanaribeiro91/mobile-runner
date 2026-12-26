import { endpointFor } from '../../../../../../shared/domain/network/network-endpoint.mjs';
import { nativeBuildKey } from '../../../../../build/infrastructure/artifacts/build-cache.mjs';
import { startObserverEndpoint } from '../../../../../observation/infrastructure/capture/collection/collector/observer-endpoint.mjs';
import { deviceAudience } from '../../routing/device/device-routes.mjs';

const observedAddress = (audience, choice, port, remoteUrls = []) => ['observed', audience, choice?.host ?? 'loopback', port, ...remoteUrls].join('|');

/** The observer of an app installed complete, without Live Reload. */
export function createBranchObserver({ buildCache, deviceRoute, hostFor, moveBridges, openRoutes, routed, runnerNote }) {
  /**
   * A packaged (Branch) app carries an inert observer that reports to this endpoint while the session is open. Where the device cannot reach this Mac the app is built without it.
   * Port and token repeat between sessions of the same build (they are compiled into the app), so a build made for them is reused.
   */
  async function startBranchObserver(entry, intent, target, context) {
    let choice = null, audience;
    try { choice = await hostFor(entry, intent, target); ({ audience } = deviceAudience(intent, target, choice)); endpointFor({ audience, port: 1, lanAddress: choice?.host }); } catch { return null; }
    const routes = await openRoutes(entry, intent, target, context, choice);
    const { endpoint, remoteUrls } = routes;
    const wanted = 41000 + ((parseInt(String(entry.state.planDigest).slice(0, 4), 16) || 0) % 20000);
    const known = await buildCache.find(nativeBuildKey({ inputs: (await entry.nativeInputsFor(false)).digest, liveAddress: observedAddress(audience, choice, wanted, remoteUrls) }));
    const observe = events => routed(entry, events);
    const reached = await startObserverEndpoint({ address: routes.bindOf(choice).address, port: wanted, onEvents: observe, ...(known?.liveToken ? { token: known.liveToken } : {}) }).catch(() => null);
    if (!reached) return null;
    const throughChannel = async (endpointAt, at) => {
      if (at?.kind !== 'adb-reverse' && at?.kind !== 'ios-reverse') return endpointAt;
      const undo = await deviceRoute(entry, target, at, endpointAt.port).catch(async error => { await endpointAt.stop(); throw error; });
      const stopEndpoint = endpointAt.stop;
      return Object.assign(endpointAt, { stop: async () => { await undo(); await stopEndpoint(); } });
    };
    if (!await throughChannel(reached, choice).catch(() => null)) return null;
    entry.observerEndpoint = reached;
    // Kept apart from the open endpoint: an attempt to move it that failed midway is tried again with the same ones, compiled into the app.
    const { port, token, path } = reached;
    const described = at => ({ address: observedAddress(deviceAudience(intent, target, at).audience, at, port, remoteUrls), token, url: endpoint(port).url.replace(/\/$/, path) });
    // Over the LAN the Mac's network can change under the packaged app: the observer and the bridges listen at the new address (same port and token) for the build that follows.
    if (audience === 'physical-device') {
      entry.hostChoice = choice;
      entry.noteReach ??= (severity, code, message) => runnerNote(entry, severity, code, message);
      entry.rebindRoutes = async next => {
        const old = entry.observerEndpoint;
        entry.observerEndpoint = null;
        await old?.stop().catch(() => {});
        await moveBridges(entry, routes, context, next);
        entry.observerEndpoint = await throughChannel(await startObserverEndpoint({ address: routes.bindOf(next).address, port, onEvents: observe, token }), next);
        entry.hostChoice = next;
        return described(next);
      };
    }
    return described(choice);
  }

  return { startBranchObserver };
}
