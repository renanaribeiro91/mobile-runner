import { requireCondition } from '../../../../../shared/domain/errors/errors.mjs';
import { STOPPED_BY_YOU } from '../../../domain/stop-reason.constants.mjs';
import { stateLinks } from './linked-projects.mjs';

const ENDING = ['STOPPING', 'STOPPED', 'FAILED', 'STOP_FAILED'];
const ANSWERING = ['REMOTE_HTTP_READY', 'HTTP_READY'];

/** Starts the app's server for the browser, on the linked projects that are still up. */
export function createWebLaunch({ failOnExit, launchDevServer, persistExtra, phase, sessions, setState, startSourceSync, stop }) {
  /** A provider stopped while the app was still preparing is not waited for: the app starts on the published address. */
  async function dropStoppedLinks(entry) {
    const gone = entry.linked.filter(link => link.source !== 'published' && ENDING.includes(sessions.get(link.sessionId)?.state.state));
    if (!gone.length) return;
    entry.linked = entry.linked.map(link => gone.includes(link) ? { ...link, source: 'published', fallbackReason: sessions.get(link.sessionId)?.stoppedByYou ? STOPPED_BY_YOU : 'stopped' } : link);
    await persistExtra(entry, { links: stateLinks(entry.linked) });
    for (const link of gone) await phase(entry, 'LINKED_PROVIDER_FAILED', `${entry.providers?.find(item => item.repository.id === link.repositoryId)?.repository.manifest.displayName ?? 'O projeto ligado'} foi parado antes de o app iniciar. O app segue com o endereço publicado.`, 'warn');
  }

  return async function launchWeb(entry, intent, runProfile, context) {
    await dropStoppedLinks(entry);
    for (const { remoteUrl, input, source } of entry.linked) if (source !== 'published') context.env[input.variable] = remoteUrl;
    await startSourceSync(entry, intent, context);
    entry.hostLaunch = { intent, profile: runProfile, context };
    const launched = await launchDevServer(entry, intent, runProfile, context);
    entry.process = launched;
    entry.controller.signal.throwIfAborted();
    requireCondition(ANSWERING.includes(launched.readiness) && launched.appReady === 'UNVERIFIED' && typeof launched.stop === 'function' && typeof launched.completed?.then === 'function', 'MFE_START_FAILED');
    // A server that answers does not prove the app opened: only the browser says so.
    await setState(entry, 'RUNNING', { port: launched.port, serverUrl: launched.serverUrl, ...(launched.remoteUrl ? { remoteUrl: launched.remoteUrl } : {}),
      readiness: launched.readiness, appReady: 'UNVERIFIED', ...(entry.live ? { live: 'ACTIVE' } : {}) });
    failOnExit(entry, launched);
    return { ...entry.state, stop: () => stop(entry.id) };
  };
}
