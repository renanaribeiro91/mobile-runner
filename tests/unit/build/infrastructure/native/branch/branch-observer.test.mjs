import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { beaconScript } from '../../../../../../src/contexts/observation/infrastructure/capture/page/bootstrap/page-bootstrap.mjs';
import { embedObserver } from '../../../../../../src/contexts/build/infrastructure/native/branch/branch-observer.mjs';
import { startObserverEndpoint } from '../../../../../../src/contexts/observation/infrastructure/capture/collection/collector/observer-endpoint.mjs';

const URL_ = 'http://10.0.2.2:41000/__runner/observe/token';
const tick = ms => new Promise(resolve => setTimeout(resolve, ms));

function page(fetchImpl) {
  const printed = [];
  const timers = [];
  const window = { fetch: fetchImpl, console: { log: (...args) => printed.push(args.join(' ')), info() {}, debug() {}, warn() {}, error() {} }, addEventListener() {}, location: { href: 'https://localhost/', origin: 'https://localhost' } };
  Object.assign(window, { window, document: {}, setTimeout: (fn, ms) => { timers.push([fn, ms]); return timers.length; }, Request: class { constructor(url) { this.url = url; this.method = 'GET'; this.headers = new Map(); } }, URL });
  vm.runInNewContext(beaconScript(URL_), window);
  return { window, printed, timers };
}

test('observador embutido: sem Runner, a falha não desliga o observador e a entrega se repete', async () => {
  let calls = 0, down = true;
  const sent = [];
  const { window, printed, timers } = page((url, init) => { calls++; if (down) return Promise.reject(new TypeError('Failed to fetch')); sent.push(JSON.parse(init.body).events.map(event => event.text)); return Promise.resolve({}); });
  const started = performance.now();
  window.console.log('olá');
  assert.ok(performance.now() - started < 50, 'não atrasa a chamada do app');
  assert.deepEqual(printed, ['olá'], 'o console do app continua funcionando');
  timers[0][0]();
  await tick(5);
  assert.equal(calls, 1);
  window.console.log('de novo');
  down = false;
  timers.at(-1)[0]();
  await tick(5);
  assert.deepEqual(sent, [['olá', 'de novo']], 'nada se perde: os eventos da falha seguem junto com os novos');
});

test('observador embutido: corpo grande não pede keepalive e o excesso da fila é avisado, nunca calado', async () => {
  const sent = [];
  const { window, timers } = page((url, init) => { sent.push(init); return Promise.resolve({}); });
  window.console.log('x'.repeat(30000));
  timers[0][0]();
  await tick(5);
  assert.equal(sent[0].keepalive, false);
  for (let index = 0; index < 5100; index++) window.console.log('e' + index);
  while (timers.length) { const [run] = timers.shift(); run(); await tick(1); }
  const texts = sent.flatMap(init => JSON.parse(init.body).events.map(event => event.text));
  assert.ok(texts.some(text => /^\d+ eventos não registrados$/.test(text)));
});

test('observador embutido: com o Runner respondendo, envia sem cabeçalho que exige preflight', async () => {
  const sent = [];
  const { window, timers } = page((url, init) => { sent.push([url, init]); return Promise.resolve({}); });
  window.console.log('olá');
  timers[0][0]();
  assert.equal(sent[0][0], URL_);
  assert.equal(sent[0][1].mode, 'no-cors');
  assert.equal(sent[0][1].headers['content-type'], 'text/plain');
  assert.equal(JSON.parse(sent[0][1].body).events[0].text, 'olá');
});

test('o observador entra só na cópia: índice, configuração e permissões', async () => {
  const work = await mkdtemp(path.join(os.tmpdir(), 'branch-observer-'));
  const assets = path.join(work, 'android/app/src/main');
  await mkdir(path.join(assets, 'assets/public'), { recursive: true });
  await writeFile(path.join(assets, 'assets/public/index.html'), `<html><head><meta http-equiv="Content-Security-Policy" content="default-src 'self' https://api.exemplo; script-src 'self'"></head></html>`);
  await writeFile(path.join(assets, 'assets/capacitor.config.json'), '{"appId":"a.b"}');
  await writeFile(path.join(assets, 'AndroidManifest.xml'), '<manifest><application></application></manifest>');
  await embedObserver({ work, platform: 'android', url: URL_ });
  const index = await readFile(path.join(assets, 'assets/public/index.html'), 'utf8');
  assert.match(index, /<head><script src="__runner-observe\.js"><\/script>/);
  assert.match(index, /connect-src 'self' https:\/\/api\.exemplo http:\/\/10\.0\.2\.2:41000/);
  assert.match(index, /script-src 'self';/);
  assert.match(await readFile(path.join(assets, 'assets/public/__runner-observe.js'), 'utf8'), /__runnerObserve/);
  const config = JSON.parse(await readFile(path.join(assets, 'assets/capacitor.config.json'), 'utf8'));
  assert.equal(config.server, undefined);
  assert.equal(config.android.webContentsDebuggingEnabled, true);
  assert.equal(config.android.allowMixedContent, true);
  await assert.rejects(embedObserver({ work, platform: 'android', url: 'https://publico.example/x' }), { code: 'NATIVE_SERVER_OVERRIDE_UNSAFE' });
});

test('ponto de chegada: só o caminho da sessão, só POST, e para de responder ao parar', async () => {
  const received = [];
  const endpoint = await startObserverEndpoint({ address: '127.0.0.1', onEvents: events => received.push(...events) });
  const base = `http://127.0.0.1:${endpoint.port}`;
  assert.equal((await fetch(base + endpoint.path)).status, 404);
  assert.equal((await fetch(`${base}/__runner/observe/outro`, { method: 'POST', body: '{}' })).status, 404);
  assert.equal((await fetch(base + endpoint.path, { method: 'POST', body: 'lixo' })).status, 204);
  assert.equal((await fetch(base + endpoint.path, { method: 'POST', body: JSON.stringify({ events: [{ kind: 'console', text: 'x' }] }) })).status, 204);
  assert.deepEqual(received, [{ kind: 'console', text: 'x' }]);
  await endpoint.stop();
  await assert.rejects(fetch(base + endpoint.path, { method: 'POST', body: '{}' }));
});
