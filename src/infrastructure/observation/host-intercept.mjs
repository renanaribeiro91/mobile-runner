// @ts-check

const pattern = (/** @type {string} */ name) => `^https?://${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(:[0-9]+)?/`;

/**
 * Has a WebKit page's own Web Inspector send its requests to `route.hosts` through the route (`Network.interceptWithRequest`, a small message: answering with the body itself
 * stalls the Simulator's inspector channel above a few tens of KB). Only those names are intercepted; anything else that reaches the handler goes on untouched.
 * Interception belongs to the page's target, so this runs again for every page the app opens. Returns the unsubscribe of the handler it added (none when `subscribed`).
 * @param {{ command(method: string, params?: object): Promise<any>, subscribe(handler: (method: string, params: any) => void): () => void }} channel
 * @param {{ hosts: Set<string>, urlFor(url: string): string }} route
 * @param {{ subscribed?: boolean }} [options]
 */
export async function interceptHosts(channel, route, { subscribed = false } = {}) {
  const off = subscribed ? () => {} : channel.subscribe((method, params) => {
    if (method !== 'Network.requestIntercepted') return;
    let target; try { target = new URL(params.request.url); } catch { /* not a URL */ }
    void (target && route.hosts.has(target.hostname)
      ? channel.command('Network.interceptWithRequest', { requestId: params.requestId, url: route.urlFor(target.href) })
      : channel.command('Network.interceptContinue', { requestId: params.requestId, stage: 'request' })).catch(() => {});
  });
  await channel.command('Network.setInterceptionEnabled', { enabled: true });
  // A name armed before on this target may be refused as a duplicate: that one is already intercepted, and the others still get theirs.
  for (const name of route.hosts) await channel.command('Network.addInterception', { url: pattern(name), stage: 'request', caseSensitive: false, isRegex: true }).catch(() => {});
  return off;
}
