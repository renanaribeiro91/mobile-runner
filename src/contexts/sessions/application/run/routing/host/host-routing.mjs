import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isPhysicalIos } from '../../../../../devices/infrastructure/ios/device/devicectl/physical-iphone.mjs';
import { interceptHosts } from '../../../../../observation/infrastructure/capture/network/host-intercept.mjs';

const onSimulator = (platform, deviceId) => platform === 'ios' && Boolean(deviceId) && !isPhysicalIos(deviceId);

/** Names the network's DNS does not know, reached by the Simulator and by an emulator the Runner boots. */
export function createHostRouting({ devices, root, runnerNote, startDns, startRoute }) {
  /** The names this Mac's DNS denied before, so the next sessions route them before the app's first request. */
  const routedFile = () => path.join(root, 'network', 'routed-hosts.json');

  const knownRouted = async () => { try { const list = JSON.parse(await readFile(routedFile(), 'utf8')); return Array.isArray(list) ? list.filter(name => typeof name === 'string') : []; } catch { return []; } };

  async function rememberRouted(host) {
    const list = await knownRouted();
    if (list.includes(host)) return;
    await mkdir(path.dirname(routedFile()), { recursive: true });
    await writeFile(routedFile(), JSON.stringify([...list, host].slice(-50)));
  }

  /**
   * A Simulator asks this Mac's DNS, which no per-device setting changes. Its WebView's own Web Inspector intercepts only the requests to the names that DNS does not know
   * and sends them to the session's loopback route, which fetches them from the public address: nothing changes on the Mac or in the app, and every other request goes straight.
   * Interception belongs to the page's target: it is armed on every page the app opens and on every new inspector connection.
   */
  async function routeHosts(entry, hosts) {
    entry.hostRoute ??= startRoute().catch(() => null);
    const route = await entry.hostRoute;
    if (!route) return null;
    for (const host of hosts) route.add(host);
    entry.routedUrl = route.original;
    const arm = async () => {
      const channel = entry.appObserver?.page?.();
      if (!channel) return;
      const subscribed = entry.interceptChannel === channel;
      entry.interceptChannel = channel;
      await interceptHosts(channel, route, { subscribed });
    };
    if (!entry.interceptWatcher) {
      entry.interceptWatcher = attached => { if (attached) void arm().catch(() => {}); };
      (entry.pageWatchers ??= new Set()).add(entry.interceptWatcher);
    }
    await arm();
    return route;
  }

  /** Names routed before on this Mac are armed as soon as the app's page attaches, before its first request: the app does not fail on them again. */
  async function routeKnown(entry, platform, deviceId) {
    if (!onSimulator(platform, deviceId)) return;
    const hosts = await knownRouted();
    if (hosts.length) await routeHosts(entry, hosts);
  }

  /** A name the DNS denied for the first time: routed from now on, remembered, and the app opens again so it loads what failed. */
  async function routeUnresolved(entry, host) {
    const device = entry.state.device;
    if (!onSimulator(entry.state.platform, device?.id) || !entry.appObserver?.page?.()) return false;
    if (!(await routeHosts(entry, [host]))) return false;
    await rememberRouted(host).catch(() => {});
    await runnerNote(entry, 'info', 'APP_HOST_ROUTED', `A DNS desta rede não conhece ${host}, que existe na internet: o Runner passou a buscá-lo pelo endereço público e abriu o app de novo.`);
    // The app opens again instead of the page reloading: a reload keeps the native side (a SQLite connection, plugins) while the page starts over, and the app fails on what already exists.
    const appId = entry.state.artifact?.appId;
    if (appId) {
      await devices.terminateApp(entry.state.platform, device.id, appId).catch(() => {});
      await devices.launchApp(entry.state.platform, device.id, appId, { signal: entry.controller.signal }).catch(() => {});
    }
    return true;
  }

  // An emulator the Runner boots asks only this local DNS (the emulator ignores any server after the first); it lives while the Runner is open.
  let dnsFallback = null;

  async function emulatorDns(intent) {
    if (intent.platform !== 'android') return [];
    dnsFallback ??= startDns().catch(() => null);
    return await dnsFallback ? ['127.0.0.1'] : [];
  }

  async function closeEmulatorDns() {
    const resolver = await dnsFallback;
    dnsFallback = null;
    await resolver?.stop().catch(() => {});
  }

  return { routeKnown, routeUnresolved, emulatorDns, closeEmulatorDns };
}
