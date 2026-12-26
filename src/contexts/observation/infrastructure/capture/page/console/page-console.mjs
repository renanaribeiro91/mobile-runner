import { formatConsole } from '../../../logs/console/console-format.mjs';

/** Hands what the app logs and the errors nobody caught to `push`; defines `show(value)`, a value as text. */
export const consoleScript = `  function show(value) {
    if (typeof value === 'string') return value;
    if (value instanceof Error) return String(value.stack || value);
    try { var json = JSON.stringify(value); return json === undefined ? String(value) : json; } catch (e) { return String(value); }
  }
  ${formatConsole}
  var groups = { group: 'start', groupCollapsed: 'collapsed', groupEnd: 'end' };
  ['log', 'info', 'debug', 'warn', 'error', 'group', 'groupCollapsed', 'groupEnd'].forEach(function (name) {
    var original = console[name], group = groups[name];
    if (typeof original !== 'function') return;
    console[name] = function () {
      try { push({ kind: 'console', level: group ? 'log' : name, group: group, text: formatConsole([].slice.call(arguments), show).text }); } catch (e) {}
      // A log never breaks the app: WebKit's own console throws RangeError building the preview of a deep object while an inspector is attached.
      try { return original.apply(this, arguments); } catch (e) { try { push({ kind: 'console', level: 'warn', text: 'O console do aparelho não conseguiu exibir a mensagem anterior: ' + e }); } catch (ignored) {} }
    };
  });
  window.addEventListener('error', function (event) {
    if (event.message) push({ kind: 'exception', text: event.message, url: event.filename, line: event.lineno });
  });
  window.addEventListener('unhandledrejection', function (event) { push({ kind: 'exception', text: 'Promise rejeitada: ' + show(event.reason) }); });
`;
