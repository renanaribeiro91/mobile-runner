// One collector for every place the app runs: the Runner's browser window (Electron debugger), the Android WebView
// (DevTools socket) and the iOS WebView (Web Inspector). Each transport hands over protocol messages by name; the
// collector turns them into the same events (console, exceptions, complete requests) and delivers them in batches,
// off the page's path. Requests leave complete (address, every header, both bodies) by the owner's decision.
import { STEP_BINDING } from '../../page/steps/page-steps.constants.mjs';
import { createConsoleEvents } from '../console/console-events.mjs';
import { createNetworkEvents } from '../network/network-events.mjs';
import { framesOf } from '../console/stack-frames.mjs';
import { FLUSH_MS, MAX_BATCH, MAX_QUEUE } from './cdp-collector.constants.mjs';

/**
 * @param {{ command(method: string, params?: object): Promise<any>, emit(events: object[]): void, flushMs?: number }} options
 * `command` sends a protocol command and resolves with its result (or rejects); `emit` receives each batch.
 */
export function createCollector({ command, emit, flushMs = FLUSH_MS, now = () => performance.now() }) {
  const queue = [];
  let closed = false;
  const ask = (method, params) => command(method, params).catch(() => undefined);
  // The timer exists only while events wait: a quiet page wakes nothing.
  let timer;
  const flush = () => { clearTimeout(timer); timer = undefined; for (const event of queue) event.age = Date.now() - event.t; while (queue.length) emit(queue.splice(0, MAX_BATCH)); };
  const push = event => {
    if (!event || closed || queue.length >= MAX_QUEUE) return;
    event.t ??= Date.now();
    queue.push(event);
    if (!timer) { timer = setTimeout(flush, flushMs); timer.unref?.(); }
  };
  let chain = Promise.resolve();
  let waiting = 0;
  // Resolving an object takes a round trip: every event waits in line so they leave in the order the page produced them.
  const ordered = work => { if (waiting >= MAX_QUEUE) return; waiting++; chain = chain.then(work).catch(() => {}).finally(() => { waiting--; }); };
  const { consoleEvent, exceptionEvent } = createConsoleEvents(ask);
  const network = createNetworkEvents({ ask, ordered, push, now });

  function onMessage(method, params = {}) {
    if (method === 'Runtime.consoleAPICalled') ordered(async () => push(await consoleEvent(params.type, params.args ?? [], '', framesOf(params.stackTrace, 1), undefined, params.type)));
    // WebKit reports the console through one domain: the objects come as parameters and lines already count from 1.
    else if (method === 'Console.messageAdded') {
      const message = params.message ?? {};
      ordered(async () => push(await consoleEvent(message.level, message.parameters ?? [], message.text, framesOf(message.stackTrace), { url: message.url, line: message.line }, message.type)));
    }
    else if (method === 'Runtime.exceptionThrown') ordered(async () => push(await exceptionEvent(params.exceptionDetails)));
    // Where the page is now, for the address bar: a full navigation (main frame) or a route change inside the document. Never a log line.
    else if (method === 'Page.frameNavigated') { if (!params.frame?.parentId) ordered(async () => push({ kind: 'location', url: params.frame?.url })); }
    else if (method === 'Page.navigatedWithinDocument') ordered(async () => push({ kind: 'location', url: params.url }));
    // What the person did, told by the page's own listener: only what the listener writes is read, never the page's words as commands.
    else if (method === 'Runtime.bindingCalled') { if (params.name === STEP_BINDING) { try { const step = JSON.parse(params.payload); if (step?.kind === 'step') { step.t = Date.now(); ordered(async () => push(step)); } } catch { /* not a step */ } } }
    else if (method === 'Log.entryAdded') ordered(async () => push({ kind: 'log', level: params.entry?.level, text: params.entry?.text }));
    else if (method.startsWith('Network.')) network.onMessage(method, params);
  }

  /** The commands every transport sends once connected. */
  const enable = webkit => Promise.all((webkit ? ['Console.enable', 'Network.enable'] : ['Network.enable', 'Runtime.enable', 'Log.enable', 'Page.enable']).map(name => ask(name).catch(error => { if (name !== 'Page.enable') throw error; })));
  return { onMessage, enable, flush, close() { if (closed) return; flush(); closed = true; network.clear(); } };
}
