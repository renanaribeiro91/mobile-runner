// @ts-check
import { diffState } from '../../../../../shared/domain/values/state/state-diff.mjs';
import { reduxHookScript } from '../../../infrastructure/inspector/state/redux-hook.mjs';
import { evaluate } from '../page/page-reading.mjs';
import { NO_HOOK, NO_STORE } from './store.constants.mjs';

/** @param {{ linkOf: (sessionId: string) => Promise<{ link: import('../../../infrastructure/inspector/connection/hub.mjs').PageLink, via: 'web' | 'cdp' | 'agent' }> }} deps */
export function createStoreReader({ linkOf }) {
  /** Actions and states of the app's store, read from the hook the Runner placed in the page. @param {{ sessionId: string, since?: number, state?: number, previous?: number }} request */
  async function store({ sessionId, since = 0, state, previous }) {
    const { link } = await linkOf(sessionId);
    const info = await evaluate(link, 'window.__runnerStore ? window.__runnerStore.info() : null');
    if (!info) {
      await link.command('Page.addScriptToEvaluateOnNewDocument', { source: reduxHookScript }).catch(() => {});
      await evaluate(link, reduxHookScript).catch(() => {});
      return { available: false, reason: 'HOOK_MISSING', message: NO_HOOK, actions: [], last: 0 };
    }
    if (!info.seen) return { available: false, reason: 'NO_STORE', message: NO_STORE, actions: [], last: info.last };
    const actions = await evaluate(link, `window.__runnerStore.actions(${Math.max(0, Math.trunc(since))})`);
    const result = { available: true, instances: info.instances, last: info.last, actions };
    if (state === undefined) return result;
    const after = await evaluate(link, `window.__runnerStore.state(${Math.trunc(state)})`);
    const before = previous === undefined ? undefined : await evaluate(link, `window.__runnerStore.state(${Math.trunc(previous)})`);
    return { ...result, state: after, ...(before === undefined ? {} : { previousState: before, diff: diffState(before, after) }) };
  }

  return { store };
}
