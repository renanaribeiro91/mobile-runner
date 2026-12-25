import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { startHostRoute } from '../../../../../src/contexts/device-route/infrastructure/host/host-route.mjs';
import { interceptHosts } from '../../../../../src/contexts/observation/infrastructure/capture/network/host-intercept.mjs';

test('a rota busca só os nomes adicionados, sem mudar método, corpo, cabeçalhos, status nem bytes', async t => {
  const upstream = http.createServer((req, res) => {
    let body = ''; req.on('data', chunk => { body += chunk; });
    req.on('end', () => { res.writeHead(201, { 'content-type': 'application/json', 'set-cookie': ['a=1', 'b=2'], 'x-host': req.headers.host }); res.end(JSON.stringify({ method: req.method, path: req.url, body, auth: req.headers.authorization })); });
  });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const route = await startHostRoute({ resolve: async host => { assert.equal(host, 'mfe.exemplo.com.br'); return '127.0.0.1'; } });
  t.after(async () => { await route.stop(); upstream.close(); });
  route.add('MFE.exemplo.com.br');
  const target = `http://mfe.exemplo.com.br:${upstream.address().port}/5.3.5/remoteEntry.js?t=1`;
  const routed = route.urlFor(target);
  assert.match(routed, /^http:\/\/127\.0\.0\.1:\d+\/http\/mfe\.exemplo\.com\.br:\d+\/5\.3\.5\/remoteEntry\.js\?t=1$/);
  const answer = await fetch(routed, { method: 'POST', body: '{"x":1}', headers: { authorization: 'Bearer t' } });
  assert.equal(answer.status, 201);
  assert.deepEqual(answer.headers.getSetCookie(), ['a=1', 'b=2']);
  assert.equal(answer.headers.get('x-host'), `mfe.exemplo.com.br:${upstream.address().port}`);
  assert.deepEqual(await answer.json(), { method: 'POST', path: '/5.3.5/remoteEntry.js?t=1', body: '{"x":1}', auth: 'Bearer t' });
  const other = await fetch(routed.replace('mfe.exemplo', 'outro.exemplo'));
  assert.equal(other.status, 404, 'um nome não adicionado nunca é buscado');
});

test('a interceptação redireciona só os nomes da rota, deixa o resto seguir e arma de novo em outra página sem assinar duas vezes', async () => {
  const sent = [], handlers = [];
  const channel = { command: async (method, params) => { sent.push([method, params]); if (method === 'Network.addInterception' && params.url.includes('repetido')) throw new Error('duplicate'); return {}; }, subscribe: handler => { handlers.push(handler); return () => {}; } };
  const route = { hosts: new Set(['repetido.exemplo.com', 'mfe.exemplo.com.br']), urlFor: url => `http://127.0.0.1:1/x?u=${encodeURIComponent(url)}` };
  await interceptHosts(channel, route);
  assert.deepEqual(sent.map(([method]) => method), ['Network.setInterceptionEnabled', 'Network.addInterception', 'Network.addInterception']);
  assert.equal(sent[2][1].url, '^https?://mfe\\.exemplo\\.com\\.br(:[0-9]+)?/');
  assert.ok(new RegExp(sent[2][1].url).test('https://mfe.exemplo.com.br/5.3.5/remoteEntry.js'));
  assert.ok(!new RegExp(sent[2][1].url).test('https://mfe.exemplo.com.br.outro.com/'));
  sent.length = 0;
  handlers[0]('Network.requestIntercepted', { requestId: 'r1', request: { url: 'https://mfe.exemplo.com.br/a.js' } });
  handlers[0]('Network.requestIntercepted', { requestId: 'r2', request: { url: 'https://api.exemplo.com.br/b' } });
  handlers[0]('Network.requestWillBeSent', { requestId: 'r3' });
  await new Promise(resolve => setImmediate(resolve));
  assert.deepEqual(sent, [['Network.interceptWithRequest', { requestId: 'r1', url: 'http://127.0.0.1:1/x?u=https%3A%2F%2Fmfe.exemplo.com.br%2Fa.js' }], ['Network.interceptContinue', { requestId: 'r2', stage: 'request' }]]);
  await interceptHosts(channel, route, { subscribed: true });
  assert.equal(handlers.length, 1);
});

test('o endereço da rota volta ao endereço que o app pediu; outros ficam como estão', async () => {
  const route = await startHostRoute();
  try {
    const routed = route.urlFor('https://mfe.exemplo.com.br/5.3.5/remoteEntry.js?t=1');
    assert.equal(route.original(routed), 'https://mfe.exemplo.com.br/5.3.5/remoteEntry.js?t=1');
    assert.equal(route.original('http://127.0.0.1:4200/main.js'), 'http://127.0.0.1:4200/main.js');
  } finally { await route.stop(); }
});

test('a resposta que o servidor corta no meio encerra o pedido, em vez de deixá-lo pendurado', async t => {
  const upstream = http.createServer((_req, res) => { res.writeHead(200, { 'content-length': 100 }); res.write('x', () => res.destroy()); });
  await new Promise(resolve => upstream.listen(0, '127.0.0.1', resolve));
  const route = await startHostRoute({ resolve: async () => '127.0.0.1' });
  t.after(async () => { await route.stop(); upstream.close(); });
  route.add('mfe.exemplo.com.br');
  const routed = route.urlFor(`http://mfe.exemplo.com.br:${upstream.address().port}/a.js`);
  await assert.rejects(fetch(routed, { signal: AbortSignal.timeout(3000) }).then(response => response.text()), error => error.name !== 'TimeoutError');
});
