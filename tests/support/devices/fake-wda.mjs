import http from 'node:http';
import { readFileSync } from 'node:fs';

const fixture = name => JSON.parse(readFileSync(new URL(`../../fixtures/wda/${name}`, import.meta.url), 'utf8'));

/**
 * A WebDriverAgent over real HTTP that answers with what the real one printed (tests/fixtures/wda) and records every command it is given.
 * `state.source` and `state.screen` can be swapped between calls; `state.calls` holds `{ method, path, body }`; `state.forgetSession()` makes the
 * next session command answer "invalid session id" once, as WDA does after it restarts.
 */
export async function fakeWda({ source = 'screens/source-settings.json', screen = 'screens/screen.json', active = 'apps/active-app.json', buttons = ['action', 'home'] } = {}) {
  const state = { source: fixture(source), screen: fixture(screen), active: fixture(active), calls: /** @type {any[]} */ ([]), alert: /** @type {{ text: string, buttons: string[] } | null} */ (null), alertCalls: /** @type {string[]} */ ([]), sessions: 0, forget: false,
    /** What each look says while the banner slides in: true when it is on top. @type {boolean[]} */
    arriving: [], banner: 0, bannerStays: false, fieldRect: { x: 0, y: 0, width: 0, height: 0 }, fieldValue: '', fieldStuck: 0,
    forgetSession() { state.forget = true; } };
  const server = http.createServer((request, response) => {
    let raw = '';
    request.on('data', chunk => { raw += chunk; });
    request.on('end', () => {
      const body = raw ? JSON.parse(raw) : undefined;
      const { pathname, search } = new URL(request.url, 'http://x');
      const reply = (value, status = 200) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify({ value })); };
      if (request.method === 'GET' && pathname === '/status') return reply(fixture('apps/status.json').value);
      if (request.method === 'GET' && pathname === '/screenshot') return reply(Buffer.from('png-de-prova').toString('base64'));
      if (request.method === 'GET' && pathname === '/wda/screen') return reply(state.screen.value);
      if (request.method === 'GET' && pathname === '/wda/activeAppInfo') return reply((state.arriving.shift() ?? state.banner-- > 0) ? { bundleId: 'com.apple.springboard', name: '' } : state.active.value);
      if (request.method === 'GET' && pathname === '/source' && search === '?format=json') return reply(state.source.value);
      if (request.method === 'POST' && pathname === '/session') { state.sessions++; return reply({ sessionId: `S${state.sessions}`, capabilities: {} }); }
      const inSession = /^\/session\/(S\d+)(\/.*)$/.exec(pathname);
      if (inSession) {
        if (state.forget) { state.forget = false; return reply({ error: 'invalid session id', message: 'Session does not exist' }, 404); }
        if (['/alert/text', '/wda/alert/buttons'].includes(inSession[2])) {
          state.alertCalls.push(inSession[2]);
          if (!state.alert) return reply({ error: 'no such alert', message: 'An attempt was made to operate on a modal dialog when one was not open.' }, 404);
          return reply(inSession[2] === '/alert/text' ? state.alert.text : state.alert.buttons);
        }
        if (inSession[2] === '/source') return reply(state.source.value);
        if (inSession[2] === '/wda/activeAppInfo') return reply(state.active.value);
        state.calls.push({ method: request.method, path: inSession[2], body });
        if (state.bannerStays && inSession[2] === '/actions') state.banner = 0;
        if (inSession[2] === '/element/F1/rect') return reply(state.fieldRect);
        if (inSession[2] === '/element/F1/attribute/value') return reply(state.fieldValue);
        if (inSession[2] === '/wda/keys' && (state.fieldStuck === true || state.fieldStuck-- > 0) === false) state.fieldValue += body.value.join('');
        if (inSession[2] === '/element/active') return reply({ ELEMENT: 'F1', 'element-6066-11e4-a52e-4f735466cecf': 'F1' });
        if (inSession[2] === '/wda/pressButton' && !buttons.includes(body?.name)) return reply({ error: 'unknown error', message: `The button '${body?.name}' is not supported. The device under test only supports the following buttons: (${buttons.join(', ')})` }, 500);
        return reply(null);
      }
      reply({ error: 'unknown command', message: `${request.method} ${pathname}` }, 404);
    });
  });
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  return { state, port: /** @type {any} */ (server.address()).port, close: () => new Promise(resolve => { server.closeAllConnections(); server.close(resolve); }) };
}
