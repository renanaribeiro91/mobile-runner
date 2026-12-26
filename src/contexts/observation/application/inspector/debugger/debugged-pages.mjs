// @ts-check
import { failed, whyOf } from '../page/page-reading.mjs';
import { SCRIPTS_ARRIVE_MS } from './page-debugger.constants.mjs';

/** @typedef {import('../../../infrastructure/inspector/connection/hub.mjs').PageLink} PageLink */
/** What the agent's debugger knows of a page: the scripts it parsed and whether it is paused. @typedef {{ link: PageLink, scripts: Map<string, { scriptId: string, url: string, lines: number }>, paused: boolean, opened: Promise<DebuggedPage>, stop: () => void }} DebuggedPage */

export const debuggerCommand = async (/** @type {PageLink} */ link, /** @type {string} */ method, /** @type {object} */ params = {}) => {
  try { return await link.command(method, params); } catch (error) { throw failed(whyOf(error, 'O depurador não respondeu.')); }
};

/** The page each session's debugger is on, with what it reported since the debugger was turned on. */
export function createDebuggedPages() {
  /** @type {Map<string, DebuggedPage>} */
  const pages = new Map();

  // The debugger is enabled once per session and never disabled while the agent works: disabling would drop its breakpoints and resume a paused page.
  async function pageOf(/** @type {string} */ sessionId, /** @type {PageLink} */ link) {
    const known = pages.get(sessionId);
    if (known?.link === link) return known.opened;
    known?.stop();
    /** @type {DebuggedPage} */
    const page = { link, scripts: new Map(), paused: false, stop: () => {}, opened: Promise.resolve(/** @type {any} */ (undefined)) };
    page.stop = link.subscribe((method, params) => {
      if (method === 'Debugger.scriptParsed' && params?.url) page.scripts.set(params.scriptId, { scriptId: params.scriptId, url: params.url, lines: params.endLine - params.startLine + 1 });
      else if (method === 'Debugger.paused') page.paused = true;
      else if (method === 'Debugger.resumed') page.paused = false;
    });
    pages.set(sessionId, page);
    // Kept as a promise: a second request in this moment waits for the scripts too, instead of reading an empty list.
    page.opened = turnOn(sessionId, page);
    return page.opened;
  }

  async function turnOn(/** @type {string} */ sessionId, /** @type {DebuggedPage} */ page) {
    // A debugger that did not turn on is not remembered: the next request turns it on again.
    try { await debuggerCommand(page.link, 'Debugger.enable'); } catch (error) { page.stop(); if (pages.get(sessionId) === page) pages.delete(sessionId); throw error; }
    await new Promise(resolve => setTimeout(resolve, SCRIPTS_ARRIVE_MS));
    return page;
  }

  function forget(/** @type {string} */ sessionId) {
    pages.get(sessionId)?.stop();
    pages.delete(sessionId);
  }

  return { pageOf, forget };
}
