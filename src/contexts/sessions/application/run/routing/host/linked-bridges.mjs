import { LIVE_RELOAD_ACCESS_MS } from '../device/device-routes.constants.mjs';

/** The bridges through which the device reaches the linked projects that run on this computer. */
export function createLinkedBridges({ deviceRoute, routeExpired, routePort, shareProxy }) {
  async function openBridges(entry, target, context, routes) {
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

  return { openBridges, moveBridges };
}
