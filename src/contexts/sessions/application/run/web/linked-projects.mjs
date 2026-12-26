import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { failureMessage, providerFailure } from '../../../domain/end/failure-message.mjs';
import { STOPPED_BY_YOU } from '../../../domain/end/stop-reason.constants.mjs';
import { isRunning } from '../../../../../shared/domain/sessions/states/session-states.mjs';
import { createLinkProviders, stateLinks } from './link-providers.mjs';

/** The other projects this app uses: started with it, reused, or switched to the published address. */
export function createLinkedProjects({ failRunning, launchLinked, persist, persistExtra, phase, restartDevServer, root, sessions }) {
  const { ensureProvider, linkProviders } = createLinkProviders({ launchLinked, persist, persistExtra, phase, root, sessions });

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
