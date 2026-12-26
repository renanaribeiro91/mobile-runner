// What the page printed or threw, as the collector's events. Objects are read whole at the page before the event leaves.
import { formatConsole } from '../../../logs/console/console-format.mjs';
import { argsText, argumentText, showNode } from './console-text.mjs';
import { SERIALIZER } from './page-serializer.mjs';
import { framesOf } from './stack-frames.mjs';
import { MAX_DEPTH, MAX_BYTES, MAX_ARGS, RESOLVE_TIMEOUT_MS, GROUPS } from '../collector/cdp-collector.constants.mjs';

const originOf = (url, line) => url ? ` (${url}${line ? `:${line}` : ''})` : '';

/** @param {(method: string, params?: object) => Promise<any>} ask sends a protocol command; resolves with nothing when it fails */
export function createConsoleEvents(ask) {
  const within = async promise => {
    let timer;
    try { return await Promise.race([promise, new Promise(resolve => { timer = setTimeout(resolve, RESOLVE_TIMEOUT_MS); timer.unref?.(); })]); }
    finally { clearTimeout(timer); }
  };
  async function resolveArgument(argument, resolved = true) {
    if (!argument || typeof argument !== 'object') return argument ?? { $: 'undefined' };
    if (argument.objectId === undefined) {
      if (argument.unserializableValue) return { $: argument.unserializableValue };
      if (argument.value !== undefined) return argument.value;
      return { $: argument.type === 'undefined' ? 'undefined' : argumentText(argument) };
    }
    let node;
    if (resolved) {
      const result = await within(ask('Runtime.callFunctionOn', { objectId: argument.objectId, functionDeclaration: SERIALIZER, arguments: [{ value: MAX_DEPTH }, { value: MAX_BYTES }], returnByValue: true }));
      if (result && !result.exceptionDetails && !result.wasThrown && result.result?.value !== undefined) node = result.result.value;
    }
    void ask('Runtime.releaseObject', { objectId: argument.objectId });
    return node ?? { $: argumentText(argument) };
  }
  const resolveAll = arguments_ => Promise.all(arguments_.map((argument, at) => resolveArgument(argument, at < MAX_ARGS)));
  async function consoleEvent(level, arguments_, text, frames, origin, type) {
    const group = GROUPS[type];
    if (group === 'end') return { kind: 'console', level: 'log', group, text: '' };
    const { items: args, text: joined } = arguments_.length ? formatConsole(await resolveAll(arguments_), showNode) : { items: [], text: text ?? '' };
    const url = origin?.url ?? frames[0]?.url, line = origin?.line ?? frames[0]?.line;
    const structured = args.some(node => node !== null && typeof node === 'object' && !('$' in node));
    return { kind: 'console', level: group ? 'log' : level, ...(group ? { group } : {}), text: joined || (level === 'error' ? `Erro sem mensagem${originOf(url, line)}` : ''), ...(structured ? { args } : {}),
      ...(frames.length ? { stack: frames } : {}), ...(url ? { url } : {}), ...(line ? { line } : {}) };
  }
  async function exceptionEvent(details = {}) {
    const thrown = details.exception;
    const frames = framesOf(details.stackTrace, 1);
    const url = details.url || frames[0]?.url, line = details.lineNumber === undefined ? frames[0]?.line : details.lineNumber + 1;
    let text, args;
    if (thrown?.description && (thrown.subtype === 'error' || thrown.objectId === undefined)) text = thrown.description.split('\n')[0];
    else if (thrown) {
      const node = await resolveArgument(thrown);
      const body = argsText([node]);
      if (body) { text = `${details.text ?? 'Uncaught'} ${body}`; if (node !== null && typeof node === 'object' && !('$' in node)) args = [node]; }
    }
    return { kind: 'exception', text: text || details.text || `Erro sem mensagem${originOf(url, line)}`, ...(args ? { args } : {}), ...(frames.length ? { stack: frames } : {}), ...(url ? { url } : {}), ...(line ? { line } : {}) };
  }

  return { consoleEvent, exceptionEvent };
}
