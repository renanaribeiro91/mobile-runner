import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { gunzipSync, gzipSync } from 'node:zlib';
import { startShareProxy } from '../../../../../../src/contexts/device-route/infrastructure/sharing/proxy/share-proxy.mjs';

const script = 'const loja = "produto";\n'.repeat(4000);
const answers = {
  '/main.js': [200, { 'content-type': 'application/javascript', etag: '"abc"', 'content-length': script.length, vary: 'Origin' }, script],
  '/chunk.js': [200, { 'content-type': 'text/javascript' }, script],
  '/lista.json': [200, { 'content-type': 'application/json', 'content-length': script.length }, script],
  '/fluxo.json': [200, { 'content-type': 'application/json' }, script],
  '/pequeno.json': [200, { 'content-type': 'application/json', 'content-length': 2 }, '{}'],
  '/foto.png': [200, { 'content-type': 'image/png', 'content-length': script.length }, script],
  '/eventos': [200, { 'content-type': 'text/event-stream' }, 'data: 1\n\n'],
  '/parte.js': [206, { 'content-type': 'text/javascript', 'content-range': `bytes 0-1999/${script.length}`, 'content-length': 2000 }, script.slice(0, 2000)],
  '/igual.js': [304, { 'content-type': 'text/javascript', etag: '"abc"' }, ''],
  '/pronto.json': [200, { 'content-type': 'application/json', 'content-encoding': 'gzip' }, gzipSync('{"ok":true}')],
};

async function route(t, compress) {
  const target = http.createServer((req, res) => { const [status, headers, body] = answers[req.url]; res.writeHead(status, headers).end(req.method === 'HEAD' ? undefined : body); });
  await new Promise(resolve => target.listen(0, '127.0.0.1', resolve));
  const events = [];
  const share = await startShareProxy({ targetPort: target.address().port, address: '127.0.0.1', trustedChannel: true, compress, observe: { script: '', onEvents: batch => events.push(...batch) } });
  t.after(async () => { await share.stop(); target.close(); });
  const get = (path, { method = 'GET', accept = 'gzip, deflate' } = {}) => new Promise((resolve, reject) => {
    http.request(new URL(path, share.url), { method, headers: { 'accept-encoding': accept } }, res => { const parts = []; res.on('data', part => parts.push(part)); res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(parts) })); }).on('error', reject).end();
  });
  return { get, events };
}

test('os arquivos do app vão compactados ao aparelho, inteiros e com os cabeçalhos certos', async t => {
  const { get } = await route(t, true);
  for (const path of ['/main.js', '/chunk.js', '/lista.json']) {
    const { headers, body } = await get(path);
    assert.equal(headers['content-encoding'], 'gzip', path);
    assert.equal(headers['content-length'], undefined, path);
    assert.ok(body.length < script.length / 10, path);
    assert.equal(gunzipSync(body).toString(), script, path);
  }
  const { headers } = await get('/main.js');
  assert.equal(headers.etag, 'W/"abc"');
  assert.equal(headers.vary, 'Origin, accept-encoding');
});

test('o que não pode ou não vale compactar passa como veio', async t => {
  const { get } = await route(t, true);
  for (const path of ['/fluxo.json', '/pequeno.json', '/foto.png', '/eventos', '/parte.js', '/igual.js']) {
    const { status, headers, body } = await get(path);
    assert.equal(headers['content-encoding'], undefined, path);
    assert.equal(status, answers[path][0]);
    assert.equal(body.toString(), String(answers[path][2]), path);
  }
  for (const accept of ['identity', 'br', 'gzip;q=0', 'gzip; q=0.0, br']) assert.equal((await get('/main.js', { accept })).headers['content-encoding'], undefined, accept);
  const head = await get('/main.js', { method: 'HEAD' });
  assert.equal(head.headers['content-length'], String(script.length));
});

test('sem pedir compactação, no cabo ou no emulador, nada muda', async t => {
  const { get } = await route(t, false);
  assert.equal((await get('/main.js')).headers['content-encoding'], undefined);
});

test('a lista de Rede guarda o texto da resposta, compactada pelo Runner ou pelo servidor do app', async t => {
  const { get, events } = await route(t, true);
  await get('/lista.json'); await get('/pronto.json');
  assert.equal(events.find(event => event.url.endsWith('/lista.json')).responseBody.body, script);
  assert.equal(events.find(event => event.url.endsWith('/pronto.json')).responseBody.body, '{"ok":true}');
});
