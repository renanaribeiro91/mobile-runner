import { errorMessages } from '../../../../../../shared/domain/errors/error-messages.mjs';
import { requireCondition } from '../../../../../../shared/domain/errors/errors.mjs';
import { dnsFailureWarning } from '../../../../../device-route/infrastructure/dns/dns-failure.mjs';
import { happenedAt } from '../../../../../observation/domain/logs/time/event-time.mjs';
import { createRouteHttp } from '../../../../../observation/infrastructure/capture/network/route-http.mjs';
import { createServiceWorkerGroup } from '../../../../../observation/infrastructure/capture/collection/network/service-worker-group.mjs';
import { bodyBuffer, observedLog, requestRecord } from '../../../../../observation/infrastructure/capture/collection/events/web-events.mjs';
import { createConsoleGroups } from '../../../../../observation/infrastructure/logs/console/console-groups.mjs';
import { newEventId } from '../../../../../observation/infrastructure/logs/reading/log-event.mjs';
import { sessionLogStore } from '../../../../../observation/infrastructure/logs/storage/store/shared-log-stores.mjs';
import { saveRequest } from '../../../../../observation/infrastructure/logs/storage/requests/request-store.mjs';
import { createReloadWatch, reloadLoopCause } from '../../../../../source/domain/live-reload/reload-loop.mjs';
import { NATIVE_TRUST_REFUSED } from './recorder.constants.mjs';
import { createBootFailureWatch } from '../watch/boot-failure-watch.mjs';

/** What the app says and asks for while it runs, recorded in the session's logs. */
export function createRecorder({ launchLinked, onLocation, onStep, root, routeHttpOptions, routeUnresolved, runnerNote, sessions, stop }) {
  const { explainBootFailure } = createBootFailureWatch({ launchLinked, root, runnerNote, stop });

  /** What the page script reports through the route: all of it while no inspector is attached, and only the requests the inspector did not see once one is (what a native bridge sends never crosses the WebView's network). */
  function routed(entry, events) {
    // Where the page is and what the person did in it never reach the inspector: they always count.
    const locations = events.filter(event => event?.kind === 'location' || event?.kind === 'step');
    if (locations.length) void recordObserved(entry.id, locations, { viaRoute: true }).catch(() => {});
    const rest = events.filter(event => !locations.includes(event));
    if (!rest.length) return;
    if (!entry.appObserver?.page?.()) { void recordObserved(entry.id, rest).catch(() => {}); return; }
    entry.routeHttp ??= createRouteHttp({ ...routeHttpOptions });
    void entry.routeHttp.unseen(rest).then(fresh => fresh.length ? recordObserved(entry.id, fresh, { viaRoute: true }) : undefined).catch(() => {});
  }

  // What the app printed and requested while the person used it in the Runner's browser window, kept in the session logs.
  async function recordObserved(id, events = [], { viaRoute = false } = {}) {
    const entry = sessions.get(id);
    requireCondition(entry, 'SESSION_NOT_FOUND');
    if (!viaRoute && entry.appObserver?.page?.()) (entry.routeHttp ??= createRouteHttp({ ...routeHttpOptions })).inspector(events);
    if (['STOPPED', 'FAILED'].includes(entry.state.state)) { await entry.swGroup?.flush(); await entry.observeStore?.close().catch(() => {}); entry.observeStore = undefined; return; }
    entry.observeStore ??= sessionLogStore({ sessionRoot: entry.root, sessionId: entry.id });
    const unresolved = new Map();
    for (const raw of events.slice(0, 500)) {
      // What the person did is for the video being recorded, never a log line.
      if (raw?.kind === 'step') { onStep(id, raw); continue; }
      // A request the session's route carried is logged with the address the app asked for.
      const routedEvent = entry.routedUrl && typeof raw.url === 'string' ? { ...raw, url: entry.routedUrl(raw.url) } : raw;
      // Without an inspector (a physical iPhone, a phone not attached yet) the page's own script is what says it loaded.
      const event = routedEvent.kind === 'location' && routedEvent.loaded === true && !entry.appObserver?.page?.() ? { ...routedEvent, kind: 'navigation' } : routedEvent;
      // Where the app's page is now: kept for the address bar, which hears about it instead of asking.
      if ((event.kind === 'location' || event.kind === 'navigation') && typeof event.url === 'string' && /^https?:/i.test(event.url)) { entry.pageUrl = event.url; onLocation(id, event.url); }
      if (typeof event.secure === 'boolean') entry.pageSecure = event.secure;
      const reloads = event.kind === 'navigation' ? (entry.reloadWatch ??= createReloadWatch()).load(Date.now(), event.url) : null;
      if (reloads) {
        const found = reloadLoopCause({ urls: entry.reloadWatch.recent(), lastError: entry.lastConsoleError });
        await entry.observeStore.append({ channel: 'runner', severity: 'warn', code: 'PAGE_RELOAD_LOOP', message: errorMessages.PAGE_RELOAD_LOOP.replace('{count}', String(reloads)).replace('{cause}', found.text),
          detail: { cause: found.cause, addresses: entry.reloadWatch.recent().slice(-10), lastError: entry.lastConsoleError }, id: newEventId(), ts: new Date().toISOString() }).catch(() => {});
      }
      // A native HTTP call the app refused on trust never reaches Rede: the device log is the only place that says why, once per session.
      if (event.kind === 'native' && !entry.trustWarned && NATIVE_TRUST_REFUSED.test(String(event.text ?? ''))) {
        entry.trustWarned = true;
        await entry.observeStore.append({ channel: 'runner', severity: 'warn', code: 'NATIVE_TRUST_REFUSED', message: errorMessages.NATIVE_TRUST_REFUSED, id: newEventId(), ts: new Date().toISOString() }).catch(() => {});
      }
      if (event.kind === 'navigation') entry.consoleGroups?.reset();
      const seen = observedLog(event);
      const log = event.kind === 'console' ? (entry.consoleGroups ??= createConsoleGroups()).take(seen ?? { message: '' }, event) : seen;
      if (!log || !seen) continue;
      const logId = newEventId();
      if (log.channel === 'http') await saveRequest(entry.root, logId, requestRecord(event), { requestBody: bodyBuffer(event.requestBody), responseBody: bodyBuffer(event.responseBody) }).catch(() => {});
      const stamped = { ...log, id: logId, ts: log.ts ?? new Date(happenedAt(event)).toISOString() };
      if ((entry.swGroup ??= createServiceWorkerGroup(item => entry.observeStore?.append(item))).take(stamped)) continue;
      await entry.observeStore.append(stamped).catch(() => {});
      if (log.channel === 'console') await explainBootFailure(entry, log).catch(() => entry.observeStore?.append({ channel: 'runner', severity: 'warn', code: 'BOOT_EXPLANATION_FAILED', message: 'O Runner não conseguiu analisar o erro do app ao iniciar; o erro continua nos logs do app.', ts: new Date().toISOString() }).catch(() => {}));
      const hostname = event.kind === 'http' && event.failed === true ? (() => { try { return new URL(event.url).hostname; } catch { return ''; } })() : '';
      if (hostname && !(entry.dnsWarned ??= new Set()).has(hostname) && ((entry.dnsTries ??= new Map()).get(hostname) ?? 0) < 2 && unresolved.size < 8) unresolved.set(hostname, event);
    }
    // A name the DNS did not know and the public internet does: one warning per host, checked side by side and only a couple of times.
    await Promise.all([...unresolved].map(async ([hostname, event]) => {
      entry.dnsTries.set(hostname, (entry.dnsTries.get(hostname) ?? 0) + 1);
      const warning = await dnsFailureWarning(event).catch(() => null);
      if (!warning) return;
      entry.dnsWarned.add(hostname);
      if (await routeUnresolved(entry, hostname).catch(() => false)) return;
      await entry.observeStore.append({ channel: 'runner', severity: 'warn', code: 'APP_HOST_UNRESOLVED', message: warning.message, ts: new Date().toISOString() }).catch(() => {});
    }));
  }

  return { routed, recordObserved };
}
