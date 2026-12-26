// @ts-check
import { reduxHookScript } from '../../../infrastructure/inspector/state/redux-hook.mjs';
import { createElementPicker } from '../elements/element-picker.mjs';
import { createElementQuery } from '../elements/elements.mjs';
import { createPageDebugger } from '../debugger/page-debugger.mjs';
import { createPagePerformance } from '../page/performance.mjs';
import { createStorageReader } from '../storage/storage.mjs';
import { createStoreReader } from '../store/store.mjs';

/** @typedef {Parameters<typeof createStorageReader>[0]} StorageDeps */

/**
 * Looks inside a session's page and storage: the inspector window, element and storage queries, the store and the app's databases. Everything attaches
 * only when asked; nothing here runs while the inspector is closed.
 * @param {Pick<StorageDeps, 'linkOf' | 'databasesOf' | 'openCopy'> & { hub: ReturnType<typeof import('../../../infrastructure/inspector/connection/hub.mjs').createInspectorHub>,
 *   webkitOf?: StorageDeps['webkitOf'], now?: () => number }} deps `webkitOf`: the WebKit Web Inspector connection of an iPhone or Simulator app, when attached.
 */
export function createInspector({ hub, linkOf, databasesOf, openCopy, webkitOf = () => undefined, now = Date.now }) {
  const { pick } = createElementPicker({ hub, linkOf });
  const { dom } = createElementQuery({ linkOf });
  const { sources, forget } = createPageDebugger({ linkOf });
  const { storage, dropCopies } = createStorageReader({ linkOf, databasesOf, openCopy, webkitOf, now });
  const { performance } = createPagePerformance({ linkOf, now });
  const { store } = createStoreReader({ linkOf });

  /** The window shows the address; the page it inspects is whichever the session has: its own protocol, or the agent the Live Reload route injects. @param {string} sessionId */
  async function open(sessionId) {
    const { link, via } = await linkOf(sessionId);
    // The store hook must exist before the app creates its store: it rides on every new document (an agent link has no such command and reads the page it is in).
    void link.command('Page.addScriptToEvaluateOnNewDocument', { source: reduxHookScript }).catch(() => {});
    return { ...(await hub.open(sessionId, link)), via };
  }

  /** The frontend's feed stops while the inspector is hidden and resumes when it is back. @param {{ sessionId: string, paused: boolean }} request */
  function pause({ sessionId, paused }) { hub.pause(sessionId, paused); return { paused }; }

  async function close(/** @type {string} */ sessionId) {
    forget(sessionId);
    await hub.close(sessionId);
    await dropCopies(sessionId);
  }

  return { open, pick, pause, close, dom, storage, sources, performance, store };
}
