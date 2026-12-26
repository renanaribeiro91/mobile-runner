import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { seconds } from '../../../domain/status/elapsed.mjs';
import { failureMessage, providerFailure } from '../../../domain/end/failure-message.mjs';
import { STOPPED_BY_YOU } from '../../../domain/end/stop-reason.constants.mjs';
import { runningProvider } from '../../links/project-links.mjs';

// A signal that already aborted never fires again: it is read first.
const waitFor = (promise, signal) => Promise.race([promise, new Promise((_, reject) => {
  if (signal.aborted) reject(signal.reason);
  else signal.addEventListener('abort', () => reject(signal.reason), { once: true });
})]);
export const stateLinks = links => links.map(({ repositoryId, sessionId, startedHere, version, source = 'local', fallbackReason }) => ({ repositoryId, sessionId, startedHere, source, ...(fallbackReason ? { fallbackReason } : {}), ...version }));

/** The provider projects of a session: each one reused or started once, and the links the session records. */
export function createLinkProviders({ launchLinked, persist, persistExtra, phase, root, sessions }) {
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

  return { ensureProvider, linkProviders };
}
