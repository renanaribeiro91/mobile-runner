/** Where the route of a session serves what observes the page, and receives what the page reports. */
export const OBSERVE_SCRIPT_PATH = '/__runner/observe.js';
export const OBSERVE_REPORT_PATH = '/__runner/observe';
export const AGENT_SCRIPT_PATH = '/__runner/agent/script.js';
export const AGENT_BELL_PATH = '/__runner/agent/bell';
export const AGENT_WS_PATH = '/__runner/agent/ws';

/** The HTML with the observer script as the first thing in the page, so it runs before the app's own scripts. */
export function injectObserver(html) {
  const tag = `<script src="${OBSERVE_SCRIPT_PATH}"></script>`;
  const head = /<head(\s[^>]*)?>/i.exec(html);
  if (head) return html.slice(0, head.index + head[0].length) + tag + html.slice(head.index + head[0].length);
  const doctype = /^\s*<!doctype[^>]*>/i.exec(html);
  return doctype ? html.slice(0, doctype[0].length) + tag + html.slice(doctype[0].length) : tag + html;
}
