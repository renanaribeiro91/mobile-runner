import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { shareTargetPort } from '../../src/domain/share.mjs';
import { lanAddress } from '../../src/infrastructure/network/endpoint-resolver.mjs';
import { startShareProxy } from '../../src/infrastructure/share-proxy.mjs';

test('só sessão web em execução com porta pode ser compartilhada', () => {
  assert.equal(shareTargetPort({ platform: 'web', state: 'RUNNING', port: 4201 }), 4201);
  for (const session of [{ platform: 'android', state: 'RUNNING', port: 1 }, { platform: 'web', state: 'STOPPED', port: 1 }, { platform: 'web', state: 'RUNNING' }]) {
    assert.throws(() => shareTargetPort(session), { code: 'SHARE_NOT_AVAILABLE' });
  }
});

test('endereço de LAN ignora interfaces internas e nunca é curinga', () => {
  assert.equal(lanAddress({ lo0: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }], en0: [{ family: 'IPv4', internal: false, address: '192.168.0.7' }] }), '192.168.0.7');
  assert.equal(lanAddress({ lo0: [{ family: 'IPv4', internal: true, address: '127.0.0.1' }] }), null);
});

test('proxy de compartilhamento encaminha ao servidor local, liga só no endereço pedido e gera QR em até 200 ms', async t => {
  const target = http.createServer((req, res) => res.end('conteudo ' + req.url));
  await new Promise(resolve => target.listen(0, '127.0.0.1', resolve));
  const share = await startShareProxy({ targetPort: target.address().port, address: '127.0.0.1' });
  t.after(async () => { await share.stop(); target.close(); });
  assert.match(share.url, /^http:\/\/127\.0\.0\.1:\d+\/__share\/[\w-]{32}$/);
  const origin = new URL(share.url).origin;
  assert.equal((await fetch(origin + '/x')).status, 403, 'sem o link não há acesso');
  assert.equal((await fetch(origin + '/__share/errado')).status, 403);
  const entry = await fetch(share.url, { redirect: 'manual' });
  assert.equal(entry.status, 302);
  assert.equal(await (await fetch(origin + '/x')).text(), 'conteudo /x', 'quem abriu o link fica autorizado');
  assert.ok(share.qrMs <= 200, `QR levou ${share.qrMs} ms`);
  assert.match(share.qr.svg, /<svg/);
  await assert.rejects(startShareProxy({ targetPort: 1, address: null }), { code: 'SHARE_NO_LAN_ADDRESS' });
});

test('compartilhamento expira, fecha o acesso e avisa quem o criou', async t => {
  const target = http.createServer((_req, res) => res.end('ok'));
  await new Promise(resolve => target.listen(0, '127.0.0.1', resolve));
  t.after(() => target.close());
  let expired = false;
  const share = await startShareProxy({ targetPort: target.address().port, address: '127.0.0.1', ttlMs: 30, onExpire: () => { expired = true; } });
  await new Promise(resolve => setTimeout(resolve, 150));
  assert.equal(expired, true);
  await assert.rejects(fetch(share.url));
});

test('rota do aparelho mantém porta e token pedidos, para não exigir nova compilação', async t => {
  const target = http.createServer((_req, res) => res.end('ok'));
  await new Promise(resolve => target.listen(0, '127.0.0.1', resolve));
  const free = http.createServer();
  await new Promise(resolve => free.listen(0, '127.0.0.1', resolve));
  const port = free.address().port;
  await new Promise(resolve => free.close(resolve));
  const share = await startShareProxy({ targetPort: target.address().port, address: '127.0.0.1', port, token: 'token-estavel' });
  t.after(async () => { await share.stop(); target.close(); });
  assert.equal(share.url, `http://127.0.0.1:${port}/__share/token-estavel`);
});

test('aparelho autorizado só passa nomeando a própria rota: rebinding e WebSocket de outro site são recusados', async t => {
  const target = http.createServer((_req, res) => res.end('ok'));
  await new Promise(resolve => target.listen(0, '127.0.0.1', resolve));
  const share = await startShareProxy({ targetPort: target.address().port, address: '127.0.0.1' });
  t.after(async () => { await share.stop(); target.close(); });
  const { port } = new URL(share.url);
  const get = headers => new Promise((resolve, reject) => http.get({ host: '127.0.0.1', port, path: '/', headers }, res => { res.resume(); resolve(res.statusCode); }).on('error', reject));
  assert.equal((await fetch(share.url, { redirect: 'manual' })).status, 302);
  assert.equal(await get({ host: `127.0.0.1:${port}` }), 200);
  assert.equal(await get({ host: `localhost:${port}`, origin: `http://localhost:${port}` }), 200, 'o Android chega pelo adb reverse');
  assert.equal(await get({ host: `10.0.2.2:${port}` }), 403, 'o apelido do emulador não é mais a rota');
  assert.equal(await get({ host: `attacker.example:${port}` }), 403, 'DNS rebinding');
  assert.equal(await get({ host: `127.0.0.1:${port}`, origin: 'http://attacker.example' }), 403, 'outra origem');
});

test('endereço de rede ignora VPN e prefere a interface Wi-Fi/Ethernet', () => {
  assert.equal(lanAddress({ utun4: [{ family: 'IPv4', internal: false, address: '10.200.0.5' }], en0: [{ family: 'IPv4', internal: false, address: '192.168.0.5' }] }), '192.168.0.5');
});

test('a rota informa quando foi a última requisição, para "conectado" valer só enquanto o aparelho pede', async t => {
  const target = http.createServer((req, res) => res.end('ok'));
  await new Promise(resolve => target.listen(0, '127.0.0.1', resolve));
  const share = await startShareProxy({ targetPort: target.address().port, address: '127.0.0.1' });
  t.after(async () => { await share.stop(); target.close(); });
  assert.equal(share.lastRequestAt(), 0, 'sem requisição não há hora');
  const origin = new URL(share.url).origin;
  await fetch(share.url, { redirect: 'manual' });
  const before = Date.now();
  await fetch(origin + '/x');
  assert.ok(share.lastRequestAt() >= before && share.lastRequestAt() <= Date.now());
});
