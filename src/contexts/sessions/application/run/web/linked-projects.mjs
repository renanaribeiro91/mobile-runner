import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { seconds } from '../../../domain/elapsed.mjs';
import { failureMessage, providerFailure } from '../../../domain/failure-message.mjs';
import { STOPPED_BY_YOU } from '../../../domain/stop-reason.constants.mjs';
import { runningProvider } from '../../project-links.mjs';
import { isRunning } from '../../../../../shared/domain/sessions/session-states.mjs';

// A signal that already aborted never fires again: it is read first.
const waitFor = (promise, signal) => Promise.race([promise, new Promise((_, reject) => {
  if (signal.aborted) reject(signal.reason);
  else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
})]);
export const stateLinks = links => links.map(({ repositoryId, sessionId, startedHere, version, source = 'local', fallbackReason }) => ({ repositoryId, sessionId, startedHere, source, ...(fallbackReason ? { fallbackReason } : {}), ...version }));

/** The other projects this app uses: started with it, reused, or switched to the published address. */
export function createLinkedProjects({ failRunning, launchLinked, persist, persistExtra, phase, restartDevServer, root, sessions }) {
  // One start per provider project at a time: consumers that ask while it starts await the same one.
  const providerStarts = new Map();

  // The provider's session id is known before it is ready: a consumer records the link from then on, so stopping the provider warns who uses it from the first second.
  const providerLaunches = new Map();

  /**
   * The live session of a provider project in the chosen version: a running one is reused, otherwise the project starts
   * as a session of its own, next to any other version of it. `started` is true for the one start that created it, so only
   * that consumer offers to stop it.
   */
  async function ensureProvider({ repository, web, version }, signal, onSession = () => {}) {
    const key = `${repository.id}|${version.sourceMode}|${version.ref ?? ''}`;
    let flight = providerStarts.get(key), started = false;
    if (!flight) {
      const live = await runningProvider(root, repository.id, version);
      flight = providerStarts.get(key);
      if (!flight && live) { await onSession(live.id); return { session: live, started }; }
      if (!flight) {
        started = true;
        // A provider starts with its own defaults: its own links are not followed.
        flight = (async () => {
          const launching = launchLinked({ repositoryId: repository.id, stage: web.environment, platform: 'web', variant: web.variant, sourceMode: version.sourceMode, ...(version.ref ? { ref: version.ref } : {}) });
          providerLaunches.set(key, launching);
          const launched = await launching;
          // The failed provider's session holds the cause, so its id travels with the error to the consumer.
          const session = await launched.ready.catch(error => { throw Object.assign(error ?? new Error(), { providerSessionId: launched.id }); });
          requireCondition(typeof session.remoteUrl === 'string', 'MFE_START_FAILED');
          return session;
        })().finally(() => { providerStarts.delete(key); providerLaunches.delete(key); });
        providerStarts.set(key, flight);
        flight.catch(() => {});
      }
    }
    const launching = providerLaunches.get(key);
    if (launching) await waitFor(launching, signal).then(({ id }) => onSession(id), () => {});
    return { session: await waitFor(flight, signal), started };
  }

  /** Links of a session: the providers it uses, each with the session serving it and whether this session started it. */
  async function linkProviders(entry, providers) {
    const signal = entry.controller.signal;
    signal.throwIfAborted();
    const starting = providers.filter(provider => !provider.running).map(provider => provider.repository.manifest.displayName);
    if (starting.length) await phase(entry, 'PHASE_LINKED_START', `Iniciando ${starting.length === 1 ? 'o projeto ligado' : 'os projetos ligados'}: ${starting.join(', ')}.`);
    // The providers do not depend on each other (a provider never follows its own links): they all start at once and the app waits for the slowest.
    const early = new Map();
    const links = await Promise.all(providers.map(async provider => {
      const name = provider.repository.manifest.displayName, since = Date.now();
      if (!provider.running) await phase(entry, 'PHASE_LINKED_PROVIDER', `${name}: iniciando…`);
      try {
        // The link is recorded as soon as the provider has a session: who uses it is known while the app still starts.
        const { session, started } = await ensureProvider(provider, signal, async sessionId => {
          early.set(provider.repository.id, { repositoryId: provider.repository.id, sessionId, startedHere: false, version: provider.version });
          await persistExtra(entry, { links: stateLinks([...early.values()]) });
        });
        await phase(entry, 'PHASE_LINKED_PROVIDER', started ? `${name}: pronto em ${seconds(since)}.` : `${name}: reaproveitado (já estava em execução).`);
        return { repositoryId: provider.repository.id, sessionId: session.id, startedHere: started, version: provider.version, remoteUrl: session.remoteUrl, input: provider.input };
      } catch (error) {
        if (signal.aborted) throw error;
        // The app still runs: without the link's variable it loads the provider's published address (its own default), and switching back to the person's code restarts only this server.
        const stopped = error?.name === 'AbortError' || sessions.get(error?.providerSessionId)?.stopRequested === true;
        const byYou = stopped && (error?.message === STOPPED_BY_YOU || sessions.get(error?.providerSessionId)?.stoppedByYou === true);
        await phase(entry, 'LINKED_PROVIDER_FAILED', stopped
          ? `${name} foi parado antes de ficar pronto. O app segue com ${name} publicado; para voltar ao seu código, inicie ${name} de novo e use "Voltar para o seu código" na sessão.`
          : `${failureMessage(providerFailure(name, error))} O app segue com ${name} publicado; depois de corrigir, use "Voltar para o seu código" na sessão.`, 'warn');
        return { repositoryId: provider.repository.id, sessionId: error?.providerSessionId, startedHere: true, version: provider.version, input: provider.input, source: 'published', fallbackReason: byYou ? STOPPED_BY_YOU : stopped ? 'stopped' : 'failed' };
      }
    }));
    entry.linked = links;
    entry.state = { ...entry.state, links: stateLinks(links) };
    await persist(entry);
    return links;
  }

  /**
   * Restarts only this session's server, in the same session, with the link's variable present (the provider's address: "own code") or absent (the app uses the
   * default of its own code: "published"). The code copy, dependencies, logs and the app on the device stay; the app on the device only reopens to load it again.
   * One switch at a time per session: the same request again waits for the one in progress.
   */
  async function switchLinkSource(entry, provider, source, reason) {
    const repositoryId = provider.repository.id, name = provider.repository.manifest.displayName, signal = entry.controller.signal;
    requireCondition(entry.hostLaunch, 'LINK_SWITCH_UNAVAILABLE');
    const current = entry.linked.find(item => item.repositoryId === repositoryId);
    // A provider that cannot start leaves the session exactly as it was.
    let ensured = null;
    if (source === 'local') {
      try { ensured = await ensureProvider(provider, signal); } catch (error) { throw signal.aborted ? error : providerFailure(name, error); }
    }
    const next = { ...current, source, fallbackReason: source === 'published' ? reason : undefined, ...(ensured ? { sessionId: ensured.session.id, remoteUrl: ensured.session.remoteUrl, startedHere: ensured.started || current.startedHere } : {}) };
    await phase(entry, 'PHASE_LINK_SWITCH', source === 'published' ? `${name}: usando o endereço publicado. Reiniciando só o servidor deste app.` : `${name}: voltando para o seu código. Reiniciando só o servidor deste app.`);
    try {
      await restartDevServer(entry, async context => {
        if (source === 'published') { delete context.env[next.input.variable]; await entry.closeBridge?.(repositoryId); }
        else context.env[next.input.variable] = entry.openBridge ? await entry.openBridge(next) : next.remoteUrl;
      });
      entry.linked = entry.linked.map(item => item.repositoryId === repositoryId ? next : item);
      await persistExtra(entry, { links: stateLinks(entry.linked) });
      await entry.reloadApp?.().catch(error => phase(entry, 'PHASE_LINK_SWITCH', `O servidor reiniciou, mas o app não reabriu sozinho: ${failureMessage(error)} Abra o app no aparelho.`, 'warn'));
      await phase(entry, 'PHASE_LINK_SWITCH', `${name}: servidor reiniciado.`);
    } catch (error) {
      if (signal.aborted || entry.stopRequested) throw error;
      await phase(entry, 'LINK_SWITCH_FAILED', failureMessage(error), 'error').catch(() => {});
      failRunning(entry, error?.code === 'PROCESS_STOP_FAILED', 'LINK_SWITCH_FAILED');
      await entry.exitCleanup;
      throw error;
    }
  }

  /**
   * The link of a running session to one provider. `local` (default) with the provider stopped starts it again (same single start per project) and the link follows it;
   * `published` and back restart only this session's server (`switchLinkSource`).
   */
  async function relink(id, repositoryId, source = 'local', reason = undefined) {
    const entry = sessions.get(id);
    requireCondition(entry?.providers && isRunning(entry.state), 'SESSION_NOT_FOUND');
    requireCondition(['local', 'published'].includes(source) && [undefined, STOPPED_BY_YOU].includes(reason), 'ARGUMENT_INVALID');
    const provider = entry.providers.find(item => item.repository.id === repositoryId);
    requireCondition(provider, 'REMOTE_LINK_UNVERIFIED');
    const key = `${repositoryId}|${source}`;
    if (entry.switching) {
      requireCondition(entry.switching.key === key, 'LINK_SWITCH_BUSY');
      await entry.switching.promise;
      return { ...entry.state };
    }
    const link = entry.state.links.find(item => item.repositoryId === repositoryId);
    const was = link?.source ?? 'local';
    if (was === 'published' && source === 'published') {
      if (reason && link.fallbackReason !== reason) { entry.linked = entry.linked.map(item => item.repositoryId === repositoryId ? { ...item, fallbackReason: reason } : item); await persistExtra(entry, { links: stateLinks(entry.linked) }); }
      return { ...entry.state };
    }
    if (was === 'local' && source === 'local') {
      const { session, started } = await ensureProvider(provider, entry.controller.signal);
      entry.state = { ...entry.state, links: entry.state.links.map(item => item.repositoryId === repositoryId ? { ...item, sessionId: session.id, startedHere: started || item.startedHere } : item) };
      await persist(entry);
      return { ...entry.state };
    }
    const promise = switchLinkSource(entry, provider, source, reason).finally(() => { entry.switching = null; });
    entry.switching = { key, promise };
    await promise;
    return { ...entry.state };
  }

  return { linkProviders, relink };
}
