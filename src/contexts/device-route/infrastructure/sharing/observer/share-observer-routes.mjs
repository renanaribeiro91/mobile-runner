// The addresses of a shared route that are the Runner's own, not the app's: the observer script, its reports and the inspector's page agent.
import { reloadChannelScript } from '../../../domain/observed-page.mjs';
import { AGENT_BELL_PATH, AGENT_SCRIPT_PATH, OBSERVE_REPORT_PATH, OBSERVE_SCRIPT_PATH } from '../../../domain/observed-page.constants.mjs';
import { receiveReport } from '../content/http-intake.mjs';

/** Answers the request when it is one of those addresses; false for a request of the app. */
export function serveObserverRoute(req, res, { observe, agent, servers }) {
  if (!observe) return false;
  const route = (req.url ?? '').split('?')[0];
  if (route === OBSERVE_SCRIPT_PATH) { res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' }).end(`${reloadChannelScript(servers)}\n${observe.script}`); return true; }
  if (route === OBSERVE_REPORT_PATH && req.method === 'POST') { receiveReport(req, res, observe.onEvents); return true; }
  // The inspector's page agent (only when asked for): its script, the doorbell that makes the page load it, and its socket (an upgrade).
  if (!route.startsWith('/__runner/agent/')) return false;
  if (!agent) { res.writeHead(404).end(); return true; }
  if (route === AGENT_SCRIPT_PATH) { void agent.script().then(body => res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8', 'cache-control': 'no-store' }).end(body), () => res.writeHead(500).end()); return true; }
  if (route === AGENT_BELL_PATH) { res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store' }); agent.ring(res); return true; }
  return false;
}
