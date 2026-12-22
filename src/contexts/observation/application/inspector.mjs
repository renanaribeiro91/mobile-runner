// @ts-check
import { RunnerError } from '../../../shared/domain/errors.mjs';
import { diffState } from '../../../shared/domain/state-diff.mjs';
import { NO_DEBUGGER, NO_HTTPONLY } from '../domain/inspector-text.mjs';
import { reduxHookScript } from '../infrastructure/inspector/redux-hook.mjs';
import { metricsFromPage, pagePerformanceExpression } from '../infrastructure/inspector/page-performance.mjs';

/** Neutral state: this page or device does not offer the reading (no debugger, no Live Reload route). */
const unavailable = (/** @type {string} */ reason) => new RunnerError('INSPECTOR_UNAVAILABLE', { reason });
/** A failure: the page should answer and did not; trying again can work. */
const failed = (/** @type {string} */ reason) => new RunnerError('INSPECTOR_FAILED', { reason });
const PAGE_WHY = { PAGE_TIMEOUT: 'O app não respondeu a tempo. Abra o app de novo no aparelho e tente outra vez.', CDP_DISCONNECTED: 'O app fechou a conexão com o inspetor. Abra o app de novo no aparelho.', MESSAGE_TOO_LARGE: 'A resposta do app passou do limite de tamanho: peça menos dados.' };
/** What a page that did not answer says, in the person's words: a protocol code never reaches the screen. @param {unknown} error @param {string} fallback */
const whyOf = (error, fallback) => { const message = String(/** @type {Error} */ (error)?.message ?? ''); return /** @type {Record<string, string>} */ (PAGE_WHY)[message] ?? (message.slice(0, 200) || fallback); };
const COPY_FRESH_MS = 10_000;
const DEFAULT_PROPS = ['display', 'color', 'background-color', 'font-size', 'font-family', 'font-weight', 'width', 'height', 'margin', 'padding', 'position'];
const STORAGE_KINDS = ['local', 'session', 'cookies', 'indexeddb', 'sqlite'];
const NO_HOOK = 'O Runner acabou de preparar a leitura do store nesta página. Recarregue o app para ele se conectar.';
const NO_STORE = 'O Runner não encontrou um store neste app: ele lê NgRx e Redux sozinhos, sem mudar o app. Se o app já tinha aberto, as ações aparecem assim que o store fizer a primeira; se usa outro tipo de estado, ele não aparece aqui.';

/** Runs an expression in the page and returns its value: a thrown error becomes the reason. @param {import('../infrastructure/inspector/hub.mjs').PageLink} link @param {string} expression */
async function evaluate(link, expression) {
  let answer;
  try { answer = await link.command('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true, timeout: 5000 }); }
  catch (error) { throw failed(whyOf(error, 'A página não respondeu.')); }
  if (answer?.exceptionDetails) throw new RunnerError('ARGUMENT_INVALID', { reason: String(answer.exceptionDetails.exception?.description ?? answer.exceptionDetails.text ?? 'A página recusou o comando.').split('\n')[0].slice(0, 200) });
  const { result } = answer ?? {};
  if (result?.value !== undefined) return result.value;
  if (result?.subtype === 'null') return null;
  if (!result?.objectId) return undefined;
  // The injected agent ignores returnByValue and hands back a reference: the page itself turns it into JSON.
  const text = await link.command('Runtime.callFunctionOn', { objectId: result.objectId, functionDeclaration: 'function () { return JSON.stringify(this); }', returnByValue: true }).catch(() => undefined);
  try { return typeof text?.result?.value === 'string' ? JSON.parse(text.result.value) : undefined; } catch { return undefined; }
}

/** A reading the page must answer: silence is a failure to try again, never an empty result. @param {import('../infrastructure/inspector/hub.mjs').PageLink} link @param {string} expression */
async function read(link, expression) {
  const value = await evaluate(link, expression);
  if (value === undefined) throw failed('A página não devolveu a leitura.');
  return value;
}

/** How the element under the pointer is outlined on the page while picking. */
const PICK_HIGHLIGHT = { contentColor: { r: 111, g: 168, b: 220, a: 0.66 }, paddingColor: { r: 147, g: 196, b: 125, a: 0.55 }, borderColor: { r: 255, g: 229, b: 153, a: 0.66 }, marginColor: { r: 246, g: 178, b: 107, a: 0.66 }, showInfo: true };

/** The component that owns an element, as the framework exposes it in development (Angular, React, Vue); nothing when it does not. Runs in the page. */
const componentProbe = `function (el) {
  var out, name = function (type) { return type && (type.displayName || type.name) || undefined; };
  try {
    if (window.ng && window.ng.getOwningComponent) { var owner = window.ng.getOwningComponent(el); if (owner) return { framework: 'angular', name: owner.constructor && owner.constructor.name }; }
    var vue = el.__vueParentComponent;
    if (vue && vue.type) return { framework: 'vue', name: name(vue.type) || vue.type.__name, file: vue.type.__file };
    if (el.__vue__ && el.__vue__.$options) return { framework: 'vue', name: el.__vue__.$options.name, file: el.__vue__.$options.__file };
    var key = Object.keys(el).filter(function (item) { return item.indexOf('__reactFiber$') === 0; })[0];
    for (var fiber = key && el[key]; fiber && !out; fiber = fiber.return) {
      if (typeof fiber.type === 'function' || (fiber.type && typeof fiber.type === 'object')) out = { framework: 'react', name: name(fiber.type) || name(fiber.type.type) || name(fiber.type.render), file: fiber._debugSource && fiber._debugSource.fileName, line: fiber._debugSource && fiber._debugSource.lineNumber };
    }
  } catch (error) {}
  return out;
}`;

const PICK_GROUP = 'runner-pick';
/**
 * The injected agent of the iPhone (chobitsu) has no `DOM.getNodeForLocation` and its overlay takes an object, not a backend id: the page itself says which element is under the point
 * (`elementFromPoint`, in the points the screen already speaks) and the overlay outlines that object, released at once so moving the pointer keeps nothing in the page; picking runs the agent's own inspect mode at the point.
 * @param {{ push(sessionId: string, method: string, params: object): boolean }} hub
 * @param {import('../infrastructure/inspector/hub.mjs').PageLink} link
 * @param {string} sessionId
 * @param {'hover' | 'select'} action
 */
async function pickByObject(hub, link, sessionId, action, x, y) {
  if (action === 'select') {
    // chobitsu has no way to hand one node to the window (`DOM.querySelector` and `DOM.requestNode` do not push it), but its own inspect mode does: it sends the node and the way to it on the pointer's move and names it on the click.
    // The pointer is the Runner's, so the events are made here, at the point, for whichever of the mouse or the touch listeners the page has.
    await link.command('Overlay.setInspectMode', { mode: 'searchForNode', highlightConfig: PICK_HIGHLIGHT });
    try {
      const result = await link.command('Runtime.evaluate', { returnByValue: true, expression: `(function () { var root = document.documentElement, at = { clientX: ${x}, clientY: ${y}, bubbles: true, cancelable: true }, hit = document.elementFromPoint(${x}, ${y});
        if (!hit) return false;
        ['mousemove', 'click'].forEach(function (type) { root.dispatchEvent(new MouseEvent(type, at)); });
        ['touchmove', 'touchend'].forEach(function (type) { var event = new Event(type, { bubbles: true, cancelable: true }), points = [{ clientX: ${x}, clientY: ${y} }]; event.touches = points; event.changedTouches = points; root.dispatchEvent(event); });
        return true; })()` });
      return { ok: result?.result?.value === true };
    } finally { await link.command('Overlay.setInspectMode', { mode: 'none', highlightConfig: {} }).catch(() => {}); }
  }
  const { result } = await link.command('Runtime.evaluate', { expression: `document.elementFromPoint(${x}, ${y})`, objectGroup: PICK_GROUP }).catch(() => ({ result: undefined }));
  if (!result?.objectId) return { ok: false };
  try { await link.command('Overlay.highlightNode', { objectId: result.objectId, highlightConfig: PICK_HIGHLIGHT }); return { ok: true }; }
  finally { void link.command('Runtime.releaseObjectGroup', { objectGroup: PICK_GROUP }).catch(() => {}); }
}

/**
 * Looks inside a session's page and storage: the inspector window, element and storage queries, the store and the app's databases. Everything attaches
 * only when asked; nothing here runs while the inspector is closed.
 * @param {{ hub: ReturnType<typeof import('../infrastructure/inspector/hub.mjs').createInspectorHub>,
 *   linkOf: (sessionId: string) => Promise<{ link: import('../infrastructure/inspector/hub.mjs').PageLink, via: 'web' | 'cdp' | 'agent' }>,
 *   databasesOf: (sessionId: string) => Promise<{ kind: 'sqlite', list(): Promise<{ name: string, size?: number }[]>, read(name: string): Promise<{ main: Buffer, wal?: Buffer }> } | undefined>,
 *   openCopy: (copy: { main: Buffer, wal?: Buffer, name: string }) => Promise<{ schema(): any[], query(request: any): any, close(): Promise<void> }>,
 *   webkitOf?: (sessionId: string) => import('../infrastructure/inspector/hub.mjs').PageLink | undefined, now?: () => number }} deps `webkitOf`: the WebKit Web Inspector connection of an iPhone or Simulator app, when attached.
 */
export function createInspector({ hub, linkOf, databasesOf, openCopy, webkitOf = () => undefined, now = Date.now }) {
  /** Breakpoints the agent set, by session, so one can be taken off by file and line. @type {Map<string, Map<string, string>>} */
  const breakpoints = new Map();
  /** The links being picked on, with the screen density each answered once: moving the pointer then costs two page commands, not four. @type {WeakMap<object, Promise<number>>} */
  const picking = new WeakMap();
  /** What the agent's debugger knows of a session: the scripts the page parsed and whether it is paused. @type {Map<string, { link: any, scripts: Map<string, any>, paused: boolean, stop: () => void }>} */
  const debuggers = new Map();
  /** One copy per session and database, held as a promise so two calls at once share it instead of each opening (and leaking) its own. @type {Map<string, { copy: Promise<Awaited<ReturnType<typeof openCopy>>>, at: number }>} */
  const copies = new Map();
  const release = async (/** @type {{ copy: Promise<{ close(): Promise<void> }> }} */ held) => { try { await (await held.copy).close(); } catch { /* it never opened */ } };
  const dropCopies = async (/** @type {string} */ sessionId) => { const mine = [...copies].filter(([key]) => key.startsWith(`${sessionId}\n`)); for (const [key] of mine) copies.delete(key); await Promise.all(mine.map(([, held]) => release(held))); };

  /** The page's whole cookie jar (HttpOnly included) from the Web Inspector connection, in the protocol's units; nothing when that connection is not attached or does not answer. */
  async function webkitCookies(/** @type {string} */ sessionId) {
    try {
      const answer = await webkitOf(sessionId)?.command('Page.getCookies', {});
      return Array.isArray(answer?.cookies) ? answer.cookies.slice(0, 200).map((/** @type {any} */ item) => ({ name: item.name, value: String(item.value).slice(0, 500), domain: item.domain, path: item.path, httpOnly: item.httpOnly, secure: item.secure, expires: item.session ? -1 : item.expires / 1000 })) : undefined;
    } catch { return undefined; }
  }

  async function copyOf(/** @type {string} */ sessionId, /** @type {any} */ source, /** @type {string} */ name) {
    const key = `${sessionId}\n${name}`;
    const held = copies.get(key);
    if (held && now() - held.at < COPY_FRESH_MS) return held.copy;
    if (held) { copies.delete(key); void release(held); }
    const made = { copy: (async () => openCopy({ ...(await source.read(name)), name }))(), at: now() };
    copies.set(key, made);
    // A copy that fails to open is not kept; one that opens after its session was closed is closed at once.
    made.copy.catch(() => { if (copies.get(key) === made) copies.delete(key); });
    return made.copy;
  }

  return {
    /** The window shows the address; the page it inspects is whichever the session has: its own protocol, or the agent the Live Reload route injects. @param {string} sessionId */
    async open(sessionId) {
      const { link, via } = await linkOf(sessionId);
      // The store hook must exist before the app creates its store: it rides on every new document (an agent link has no such command and reads the page it is in).
      void link.command('Page.addScriptToEvaluateOnNewDocument', { source: reduxHookScript }).catch(() => {});
      return { ...(await hub.open(sessionId, link)), via };
    },
    /**
     * Picking an element on the mirrored screen: `hover` outlines the element under the pointer on the page, `select` hands it to the Elements panel as if it had been picked
     * there, `stop` takes the outline off. `x` and `y` are the screen's own units (capture pixels; points on an iPhone); the page wants CSS pixels.
     * @param {{ sessionId: string, action: 'hover' | 'select' | 'stop', x?: number, y?: number }} request
     */
    async pick({ sessionId, action, x = 0, y = 0 }) {
      const { link, via } = await linkOf(sessionId);
      if (action === 'stop') { picking.delete(link); hub.push(sessionId, 'Overlay.inspectModeCanceled', {}); await link.command('Overlay.hideHighlight').catch(() => {}); return { ok: true }; }
      // The page draws an outline only after DOM and Overlay are enabled; the density is read once per pick, not at every move of the pointer.
      let armed = picking.get(link);
      if (!armed) {
        armed = Promise.all([link.command('DOM.enable').catch(() => {}), link.command('Overlay.enable').catch(() => {}), via === 'agent' ? 1 : evaluate(link, 'devicePixelRatio').catch(() => 1)]).then(([, , density]) => Number(density) || 1);
        picking.set(link, armed);
      }
      const scale = await armed;
      if (via === 'agent') return pickByObject(hub, link, sessionId, action, Math.round(x / scale), Math.round(y / scale));
      let node;
      try { node = await link.command('DOM.getNodeForLocation', { x: Math.round(x / scale), y: Math.round(y / scale), includeUserAgentShadowDOM: false }); }
      catch { throw new RunnerError('INSPECTOR_UNAVAILABLE', { reason: 'Esta página não informa o elemento sob um ponto: use o seletor do próprio painel Elementos.' }); }
      if (!node?.backendNodeId) return { ok: false };
      if (action === 'select') {
        await link.command('Overlay.hideHighlight').catch(() => {});
        return { ok: hub.push(sessionId, 'Overlay.inspectNodeRequested', { backendNodeId: node.backendNodeId }) };
      }
      await link.command('Overlay.highlightNode', { backendNodeId: node.backendNodeId, highlightConfig: PICK_HIGHLIGHT });
      return { ok: true };
    },
    /** The frontend's feed stops while the inspector is hidden and resumes when it is back. @param {{ sessionId: string, paused: boolean }} request */
    pause({ sessionId, paused }) { hub.pause(sessionId, paused); return { paused }; },
    /** @param {string} sessionId */
    async close(sessionId) { breakpoints.delete(sessionId); debuggers.get(sessionId)?.stop(); debuggers.delete(sessionId); await hub.close(sessionId); await dropCopies(sessionId); },

    /** Elements that match, with the computed value of the properties asked for. @param {{ sessionId: string, selector: string, properties?: string[], limit?: number, component?: boolean }} request */
    async dom({ sessionId, selector, properties = DEFAULT_PROPS, limit = 5, component = false }) {
      if (typeof selector !== 'string' || !selector.length || selector.length > 500) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga um seletor CSS.' });
      if (!properties.every(name => /^-{0,2}[a-z][a-z0-9-]{1,60}$/.test(name)) || properties.length > 40) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Propriedades CSS inválidas (até 40).' });
      const { link } = await linkOf(sessionId);
      return read(link, `(function (selector, props, limit, withComponent) {
        var list = Array.prototype.slice.call(document.querySelectorAll(selector));
        var componentOf = ${componentProbe};
        return { total: list.length, items: list.slice(0, limit).map(function (el) {
          var style = getComputedStyle(el), box = el.getBoundingClientRect(), computed = {};
          props.forEach(function (name) { computed[name] = style.getPropertyValue(name); });
          return { tag: el.tagName.toLowerCase(), id: el.id || undefined, classes: Array.prototype.slice.call(el.classList), text: (el.textContent || '').trim().slice(0, 200),
            rect: { x: Math.round(box.x), y: Math.round(box.y), width: Math.round(box.width), height: Math.round(box.height) }, computed: computed, component: withComponent ? componentOf(el) : undefined };
        }) };
      })(${JSON.stringify(selector)}, ${JSON.stringify(properties)}, ${Math.min(Math.max(1, Math.trunc(limit)), 50)}, ${component === true})`);
    },

    /** What the app keeps: localStorage, sessionStorage, cookies, and the databases (IndexedDB in the page, SQLite files on the device), listed, described and read through one door. @param {{ sessionId: string, kind: string, action?: 'databases' | 'schema' | 'query' | 'get' | 'set' | 'remove', key?: string, value?: string, database?: string, table?: string, sql?: string, limit?: number, offset?: number }} request */
    async storage({ sessionId, kind, action = 'databases', database, table, sql, limit, offset, key, value }) {
      if (!STORAGE_KINDS.includes(kind)) throw new RunnerError('ARGUMENT_INVALID', { reason: `kind: ${STORAGE_KINDS.join(', ')}.` });
      if (['get', 'set', 'remove'].includes(action)) {
        // Editing is the page's own key-value storage, as in the DevTools Application panel; cookies and databases stay read-only.
        if (kind !== 'local' && kind !== 'session') throw new RunnerError('ARGUMENT_INVALID', { reason: 'Só localStorage e sessionStorage podem ser editados.' });
        if (typeof key !== 'string' || !key.length) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga a chave.' });
        if (action === 'set' && typeof value !== 'string') throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga o valor.' });
        const { link } = await linkOf(sessionId);
        const store = kind === 'local' ? 'localStorage' : 'sessionStorage';
        if (action === 'get') return { kind, key, value: await read(link, `${store}.getItem(${JSON.stringify(key)})`) };
        await read(link, action === 'set' ? `(${store}.setItem(${JSON.stringify(key)}, ${JSON.stringify(value)}), true)` : `(${store}.removeItem(${JSON.stringify(key)}), true)`);
        return { kind, key, ...(action === 'set' ? { saved: true } : { removed: true }) };
      }
      if (kind === 'sqlite') {
        const source = await databasesOf(sessionId);
        if (action === 'databases') return { kind, databases: source ? await source.list() : [] };
        if (!source) throw new RunnerError('ARGUMENT_INVALID', { reason: 'O app não tem banco SQLite nesta sessão.' });
        if (typeof database !== 'string') throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga o banco.' });
        const copy = await copyOf(sessionId, source, database);
        return { kind, ...(action === 'schema' ? { tables: copy.schema() } : copy.query({ table, sql, limit, offset })) };
      }
      const { link, via } = await linkOf(sessionId);
      if (kind === 'indexeddb') {
        if (action === 'databases') return { kind, databases: (await read(link, indexedDbListing)).map((/** @type {any} */ item) => ({ name: item.name })) };
        if (!database) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga o banco.' });
        if (action === 'schema') return { kind, tables: (await read(link, indexedDbListing)).find((/** @type {any} */ item) => item.name === database)?.stores ?? [] };
        if (typeof table !== 'string') throw new RunnerError('ARGUMENT_INVALID', { reason: 'Num navegador a leitura é por object store: diga table.' });
        return { kind, ...(await read(link, indexedDbRows(database, table, Math.min(Math.max(1, Math.trunc(limit ?? 100)), 500), Math.max(0, Math.trunc(offset ?? 0))))) };
      }
      const origin = await read(link, 'location.origin');
      if (kind === 'cookies') {
        // The agent's own Network.getCookies only reads document.cookie: its answer would hide the jar below.
        if (via !== 'agent') try {
          const { cookies } = await link.command('Network.getCookies', { urls: [await evaluate(link, 'location.href')] });
          if (Array.isArray(cookies)) return { origin, kind, items: cookies.slice(0, 200).map(item => ({ name: item.name, value: String(item.value).slice(0, 500), domain: item.domain, path: item.path, httpOnly: item.httpOnly, secure: item.secure, expires: item.expires })) };
        } catch { /* this page's protocol has no cookie jar: document.cookie below */ }
        const items = await read(link, `document.cookie.split('; ').filter(Boolean).map(function (pair) { var at = pair.indexOf('='); return { name: pair.slice(0, at), value: pair.slice(at + 1).slice(0, 500) }; })`);
        const jar = via === 'agent' ? await webkitCookies(sessionId) : undefined;
        if (jar) return { origin, kind, items: [...jar, ...items.filter((/** @type {{ name: string }} */ item) => !jar.some(known => known.name === item.name))].slice(0, 200) };
        return { origin, kind, items, note: via === 'agent' ? NO_HTTPONLY : 'Aqui aparecem só os cookies que a própria página consegue ler; os protegidos, que ela não lê, não aparecem por este caminho.' };
      }
      const items = await read(link, `(function (store) { return Object.keys(store).slice(0, 200).map(function (key) { return { key: key, value: String(store.getItem(key)).slice(0, 500) }; }); })(${kind === 'local' ? 'localStorage' : 'sessionStorage'})`);
      return { origin, kind, items };
    },

    /**
     * The Fontes tab for the agent, on the same protocol channel: scripts, source, breakpoints, pause and steps, and evaluation. A page without a debugger answers with the tab's own reason.
     * @param {{ sessionId: string, action: 'scripts' | 'source' | 'breakpoint_set' | 'breakpoint_remove' | 'pause' | 'resume' | 'step_over' | 'step_into' | 'step_out' | 'evaluate', url?: string, scriptId?: string, line?: number, condition?: string, breakpointId?: string, expression?: string }} request
     */
    async sources({ sessionId, action, url, scriptId, line, condition, breakpointId, expression }) {
      const { link, via } = await linkOf(sessionId);
      if (action === 'evaluate') {
        if (typeof expression !== 'string' || !expression.trim()) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga o que rodar.' });
        return { value: await evaluate(link, expression) };
      }
      if (via === 'agent') throw unavailable(NO_DEBUGGER);
      const command = async (/** @type {string} */ method, /** @type {object} */ params = {}) => { try { return await link.command(method, params); } catch (error) { throw failed(whyOf(error, 'O depurador não respondeu.')); } };
      // The debugger is enabled once per session and never disabled while the agent works: disabling would drop its breakpoints and resume a paused page.
      let state = debuggers.get(sessionId);
      if (!state || state.link !== link) {
        state?.stop();
        /** @type {{ link: typeof link, scripts: Map<string, { scriptId: string, url: string, lines: number }>, paused: boolean, stop: () => void }} */
        const fresh = { link, scripts: new Map(), paused: false, stop: () => {} };
        fresh.stop = link.subscribe((method, params) => {
          if (method === 'Debugger.scriptParsed' && params?.url) fresh.scripts.set(params.scriptId, { scriptId: params.scriptId, url: params.url, lines: params.endLine - params.startLine + 1 });
          else if (method === 'Debugger.paused') fresh.paused = true;
          else if (method === 'Debugger.resumed') fresh.paused = false;
        });
        debuggers.set(sessionId, fresh);
        state = fresh;
        await command('Debugger.enable');
        await new Promise(resolve => setTimeout(resolve, 300));
      }
      const known = state;
      const byUrl = (/** @type {string} */ part) => [...known.scripts.values()].find(script => script.url === part || script.url.endsWith(`/${part}`) || script.url.includes(part));
      const framesOf = (/** @type {any} */ paused) => (paused?.callFrames ?? []).slice(0, 10).map((/** @type {any} */ frame) => ({ function: frame.functionName || '(anônima)', url: frame.url, line: frame.location.lineNumber + 1 }));
      /** The next pause the page reports, or nothing after `ms`; the timer never outlives the answer. @param {number} ms */
      const nextPause = ms => new Promise(resolve => {
        const timer = setTimeout(() => { stop(); resolve(undefined); }, ms);
        const stop = link.subscribe((event, params) => { if (event === 'Debugger.paused') { clearTimeout(timer); stop(); resolve(params); } });
      });
      if (action === 'scripts') return { scripts: [...known.scripts.values()].slice(0, 200), paused: known.paused };
      if (action === 'source') {
        const script = scriptId ? known.scripts.get(scriptId) ?? { scriptId } : url ? byUrl(url) : undefined;
        if (!script) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga o arquivo (url) ou o scriptId; scripts lista os que a página carregou.' });
        const { scriptSource } = await command('Debugger.getScriptSource', { scriptId: script.scriptId });
        return { url: /** @type {any} */ (script).url, source: String(scriptSource).slice(0, 200_000), truncated: String(scriptSource).length > 200_000 };
      }
      if (action === 'breakpoint_set') {
        if (!url || !Number.isInteger(line) || /** @type {number} */ (line) < 1) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga o arquivo (url) e a linha (a partir de 1).' });
        const script = byUrl(url);
        const set = await command('Debugger.setBreakpointByUrl', { lineNumber: /** @type {number} */ (line) - 1, url: script?.url ?? url, ...(condition ? { condition } : {}) });
        (breakpoints.get(sessionId) ?? breakpoints.set(sessionId, new Map()).get(sessionId))?.set(`${script?.url ?? url}:${line}`, set.breakpointId);
        return { breakpointId: set.breakpointId, url: script?.url ?? url, line, locations: (set.locations ?? []).length };
      }
      if (action === 'breakpoint_remove') {
        const mine = breakpoints.get(sessionId);
        const key = [...(mine?.keys() ?? [])].find(item => url && line && item.endsWith(`${url}:${line}`) || (url && !line && item.includes(url)));
        const id = breakpointId ?? (key ? mine?.get(key) : undefined);
        if (!id) throw new RunnerError('ARGUMENT_INVALID', { reason: 'Diga o breakpointId ou o arquivo e a linha de um breakpoint que o Claude pôs.' });
        await command('Debugger.removeBreakpoint', { breakpointId: id });
        if (key) mine?.delete(key);
        return { removed: id };
      }
      if (action === 'pause') {
        const paused = nextPause(3000);
        await command('Debugger.pause');
        const hit = await paused;
        return hit ? { paused: true, frames: framesOf(hit) } : { paused: false, note: 'A página não parou em 3 s: sem código rodando agora, ela pausa na próxima instrução executada.' };
      }
      const method = { resume: 'Debugger.resume', step_over: 'Debugger.stepOver', step_into: 'Debugger.stepInto', step_out: 'Debugger.stepOut' }[/** @type {'resume' | 'step_over' | 'step_into' | 'step_out'} */ (action)];
      if (!method) throw new RunnerError('ARGUMENT_INVALID', { reason: 'action: scripts, source, breakpoint_set, breakpoint_remove, pause, resume, step_over, step_into, step_out, evaluate.' });
      const next = nextPause(action === 'resume' ? 500 : 2000);
      await command(method);
      const hit = await next;
      return hit ? { paused: true, frames: framesOf(hit) } : { paused: false };
    },

    /** How the page is doing now, with the same fields in every mode: the protocol's own metrics where it has them (browser, Android), always completed by what the page itself reports; what no engine exposes stays out. `gc` collects garbage first so the memory is what the page really holds (the agent has no collector). @param {{ sessionId: string, gc?: boolean }} request */
    async performance({ sessionId, gc = false }) {
      const { link, via } = await linkOf(sessionId);
      const collects = via !== 'agent';
      /** @type {Record<string, number>} */
      let by = {};
      try {
        if (collects) {
          await link.command('Performance.enable', {});
          if (gc) await link.command('HeapProfiler.collectGarbage', {}).catch(() => {});
          const { metrics } = await link.command('Performance.getMetrics', {});
          by = Object.fromEntries((metrics ?? []).map((/** @type {{ name: string, value: number }} */ item) => [item.name, item.value]));
        }
      } catch (error) {
        throw failed(whyOf(error, 'A página não respondeu às métricas.'));
      }
      // With a protocol the page's own reading only completes the answer; without one it is the answer.
      const page = metricsFromPage(await (collects ? evaluate(link, pagePerformanceExpression).catch(() => undefined) : read(link, pagePerformanceExpression)));
      return { at: new Date(now()).toISOString(), collected: collects && gc, canCollect: collects, heapUsedBytes: by.JSHeapUsedSize ?? page.heapUsedBytes, heapTotalBytes: by.JSHeapTotalSize ?? page.heapTotalBytes, domNodes: by.Nodes ?? page.domNodes, documents: by.Documents ?? page.documents,
        eventListeners: by.JSEventListeners, layouts: by.LayoutCount, styleRecalcs: by.RecalcStyleCount, layoutSeconds: by.LayoutDuration, scriptSeconds: by.ScriptDuration, taskSeconds: by.TaskDuration,
        loadSeconds: page.loadSeconds, firstPaintSeconds: page.firstPaintSeconds, resources: page.resources, fps: page.fps };
    },

    /** Actions and states of the app's store, read from the hook the Runner placed in the page. @param {{ sessionId: string, since?: number, state?: number, previous?: number }} request */
    async store({ sessionId, since = 0, state, previous }) {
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
    },
  };
}

const indexedDbOpen = `function (name) { return new Promise(function (resolve, reject) { var request = indexedDB.open(name); request.onsuccess = function () { resolve(request.result); }; request.onerror = function () { reject(request.error); }; }); }`;
const indexedDbListing = `(async function () {
  if (!indexedDB.databases) return [];
  var open = ${indexedDbOpen}, out = [];
  for (var info of (await indexedDB.databases()).slice(0, 50)) {
    var db = await open(info.name), stores = [];
    for (var name of Array.prototype.slice.call(db.objectStoreNames)) {
      var count = await new Promise(function (resolve) { var request = db.transaction(name).objectStore(name).count(); request.onsuccess = function () { resolve(request.result); }; request.onerror = function () { resolve(undefined); }; });
      stores.push({ name: name, rows: count });
    }
    db.close(); out.push({ name: info.name, version: info.version, stores: stores });
  }
  return out;
})()`;
const indexedDbRows = (/** @type {string} */ database, /** @type {string} */ store, /** @type {number} */ limit, /** @type {number} */ offset) => `(async function () {
  var db = await (${indexedDbOpen})(${JSON.stringify(database)});
  try {
    var rows = [], skipped = 0, more = false;
    await new Promise(function (resolve, reject) {
      var request = db.transaction(${JSON.stringify(store)}).objectStore(${JSON.stringify(store)}).openCursor();
      request.onerror = function () { reject(request.error); };
      request.onsuccess = function () {
        var cursor = request.result;
        if (!cursor) return resolve();
        if (skipped < ${offset}) { skipped++; return cursor.continue(); }
        if (rows.length >= ${limit}) { more = true; return resolve(); }
        var value; try { value = JSON.parse(JSON.stringify(cursor.value)); } catch (e) { value = String(cursor.value); }
        rows.push({ key: cursor.key, value: value }); cursor.continue();
      };
    });
    return { columns: ['key', 'value'], rows: rows, offset: ${offset}, more: more };
  } finally { db.close(); }
})()`;
