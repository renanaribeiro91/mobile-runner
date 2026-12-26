import { remoteRequests } from '../../routing/device/device-routes.mjs';

/** What the rest of the Runner may read from the sessions of this process. */
export function createSessionViews(sessions) {
  return {
    /** The page connection the app's WebView shares with the recorder, when attached. */
    agentOf: id => sessions.get(id)?.agent,
    peersOf: id => [...(sessions.get(id)?.livePeers ?? [])],
    pageOf: id => sessions.get(id)?.appObserver?.page?.(),
    /** The last address the app's page reported. */
    pageUrl: id => sessions.get(id)?.pageUrl,
    /** Hears the app's WebView page attach and drop (it restarts); returns the way to stop listening. */
    watchPage(id, watcher) {
      const entry = sessions.get(id);
      if (!entry) return () => {};
      (entry.pageWatchers ??= new Set()).add(watcher);
      return () => entry.pageWatchers.delete(watcher);
    },
    /** Every session this Runner holds, as last saved. */
    states: () => [...sessions.values()].flatMap(entry => entry.state ? [entry.state] : []),
    get(id) {
      const entry = sessions.get(id);
      return entry?.state && { ...entry.state,
        ...(entry.liveProxy ? { deviceRequests: entry.liveProxy.requests(), deviceLastRequestAt: entry.liveProxy.lastRequestAt() } : {}),
        ...(entry.remoteProxies?.length ? { remoteRequests: remoteRequests(entry) } : {}) };
    },
  };
}
