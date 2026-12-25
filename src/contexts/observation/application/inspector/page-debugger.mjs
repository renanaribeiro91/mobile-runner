// @ts-check
import { NO_DEBUGGER } from '../../domain/inspector/inspector-text.mjs';
import { evaluate, failed, invalid, unavailable, whyOf } from './page-reading.mjs';

/** @typedef {import('../../infrastructure/inspector/connection/hub.mjs').PageLink} PageLink */
/** What the agent's debugger knows of a page: the scripts it parsed and whether it is paused. @typedef {{ link: PageLink, scripts: Map<string, { scriptId: string, url: string, lines: number }>, paused: boolean, stop: () => void }} DebuggedPage */
/** @typedef {{ sessionId: string, action: string, url?: string, scriptId?: string, line?: number, condition?: string, breakpointId?: string, expression?: string }} SourcesRequest */

/** The page announces the scripts it already has right after the debugger is enabled. */
const SCRIPTS_ARRIVE_MS = 300;
const PAUSE_MS = 3000;
const STEP_MS = 2000;
const RESUME_MS = 500;
const MAX_SOURCE = 200_000;
const STEPS = Object.freeze({ resume: 'Debugger.resume', step_over: 'Debugger.stepOver', step_into: 'Debugger.stepInto', step_out: 'Debugger.stepOut' });

const command = async (/** @type {PageLink} */ link, /** @type {string} */ method, /** @type {object} */ params = {}) => {
  try { return await link.command(method, params); } catch (error) { throw failed(whyOf(error, 'O depurador não respondeu.')); }
};
const framesOf = (/** @type {any} */ paused) => (paused?.callFrames ?? []).slice(0, 10).map((/** @type {any} */ frame) => ({ function: frame.functionName || '(anônima)', url: frame.url, line: frame.location.lineNumber + 1 }));
const scriptAt = (/** @type {DebuggedPage} */ page, /** @type {string} */ part) => [...page.scripts.values()].find(script => script.url === part || script.url.endsWith(`/${part}`) || script.url.includes(part));

/** The next pause the page reports, or nothing after `ms`; the timer never outlives the answer. @param {PageLink} link @param {number} ms @returns {Promise<any>} */
const nextPause = (link, ms) => new Promise(resolve => {
  const timer = setTimeout(() => { stop(); resolve(undefined); }, ms);
  const stop = link.subscribe((event, params) => { if (event === 'Debugger.paused') { clearTimeout(timer); stop(); resolve(params); } });
});

/** Runs a command that should end in a pause and says where the page stopped, if it did. @param {PageLink} link @param {string} method @param {number} ms */
async function untilPaused(link, method, ms) {
  const next = nextPause(link, ms);
  await command(link, method);
  const hit = await next;
  return hit ? { paused: true, frames: framesOf(hit) } : { paused: false };
}

/** The Fontes tab for the agent. @param {{ linkOf: (sessionId: string) => Promise<{ link: PageLink, via: 'web' | 'cdp' | 'agent' }> }} deps */
export function createPageDebugger({ linkOf }) {
  /** Breakpoints the agent set, by session, so one can be taken off by file and line. @type {Map<string, Map<string, string>>} */
  const breakpoints = new Map();
  /** @type {Map<string, DebuggedPage>} */
  const pages = new Map();

  // The debugger is enabled once per session and never disabled while the agent works: disabling would drop its breakpoints and resume a paused page.
  async function pageOf(/** @type {string} */ sessionId, /** @type {PageLink} */ link) {
    const known = pages.get(sessionId);
    if (known?.link === link) return known;
    known?.stop();
    /** @type {DebuggedPage} */
    const page = { link, scripts: new Map(), paused: false, stop: () => {} };
    page.stop = link.subscribe((method, params) => {
      if (method === 'Debugger.scriptParsed' && params?.url) page.scripts.set(params.scriptId, { scriptId: params.scriptId, url: params.url, lines: params.endLine - params.startLine + 1 });
      else if (method === 'Debugger.paused') page.paused = true;
      else if (method === 'Debugger.resumed') page.paused = false;
    });
    pages.set(sessionId, page);
    await command(link, 'Debugger.enable');
    await new Promise(resolve => setTimeout(resolve, SCRIPTS_ARRIVE_MS));
    return page;
  }

  async function source(/** @type {DebuggedPage} */ page, /** @type {SourcesRequest} */ { scriptId, url }) {
    const script = scriptId ? page.scripts.get(scriptId) ?? { scriptId } : url ? scriptAt(page, url) : undefined;
    if (!script) throw invalid('Diga o arquivo (url) ou o scriptId; scripts lista os que a página carregou.');
    const { scriptSource } = await command(page.link, 'Debugger.getScriptSource', { scriptId: script.scriptId });
    return { url: /** @type {any} */ (script).url, source: String(scriptSource).slice(0, MAX_SOURCE), truncated: String(scriptSource).length > MAX_SOURCE };
  }

  async function setBreakpoint(/** @type {DebuggedPage} */ page, /** @type {SourcesRequest} */ { sessionId, url, line, condition }) {
    if (!url || line === undefined || !Number.isInteger(line) || line < 1) throw invalid('Diga o arquivo (url) e a linha (a partir de 1).');
    const file = scriptAt(page, url)?.url ?? url;
    const set = await command(page.link, 'Debugger.setBreakpointByUrl', { lineNumber: line - 1, url: file, ...(condition ? { condition } : {}) });
    const mine = breakpoints.get(sessionId) ?? new Map();
    breakpoints.set(sessionId, mine.set(`${file}:${line}`, set.breakpointId));
    return { breakpointId: set.breakpointId, url: file, line, locations: (set.locations ?? []).length };
  }

  async function removeBreakpoint(/** @type {DebuggedPage} */ page, /** @type {SourcesRequest} */ { sessionId, url, line, breakpointId }) {
    const mine = breakpoints.get(sessionId);
    const key = [...(mine?.keys() ?? [])].find(item => url && (line ? item.endsWith(`${url}:${line}`) : item.includes(url)));
    const id = breakpointId ?? (key ? mine?.get(key) : undefined);
    if (!id) throw invalid('Diga o breakpointId ou o arquivo e a linha de um breakpoint que o Claude pôs.');
    await command(page.link, 'Debugger.removeBreakpoint', { breakpointId: id });
    if (key) mine?.delete(key);
    return { removed: id };
  }

  async function pause(/** @type {DebuggedPage} */ page) {
    const answer = await untilPaused(page.link, 'Debugger.pause', PAUSE_MS);
    return answer.paused ? answer : { ...answer, note: 'A página não parou em 3 s: sem código rodando agora, ela pausa na próxima instrução executada.' };
  }

  /** @type {Record<string, (page: DebuggedPage, request: SourcesRequest) => any>} */
  const actions = {
    scripts: page => ({ scripts: [...page.scripts.values()].slice(0, 200), paused: page.paused }),
    source, breakpoint_set: setBreakpoint, breakpoint_remove: removeBreakpoint, pause,
    ...Object.fromEntries(Object.entries(STEPS).map(([action, method]) => [action, (/** @type {DebuggedPage} */ page) => untilPaused(page.link, method, action === 'resume' ? RESUME_MS : STEP_MS)])),
  };

  /** Scripts, source, breakpoints, pause and steps, and evaluation, on the page's own protocol channel. A page without a debugger answers with the tab's own reason. @param {SourcesRequest} request */
  async function sources(request) {
    const { sessionId, action, expression } = request;
    const { link, via } = await linkOf(sessionId);
    if (action === 'evaluate') {
      if (typeof expression !== 'string' || !expression.trim()) throw invalid('Diga o que rodar.');
      return { value: await evaluate(link, expression) };
    }
    if (via === 'agent') throw unavailable(NO_DEBUGGER);
    if (!Object.hasOwn(actions, action)) throw invalid(`action: ${Object.keys(actions).join(', ')}, evaluate.`);
    return actions[action](await pageOf(sessionId, link), request);
  }

  function forget(/** @type {string} */ sessionId) {
    breakpoints.delete(sessionId);
    pages.get(sessionId)?.stop();
    pages.delete(sessionId);
  }

  return { sources, forget };
}
